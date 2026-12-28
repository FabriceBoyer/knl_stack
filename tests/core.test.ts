import oxigraph from 'oxigraph'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entity, Summary } from '../src/core/model'
import { buildChanges, checkStack } from '../src/core/plan'
import { invert, literal, toUpdate } from '../src/core/rdf'
import { Repository } from '../src/core/repository'
import { normalizeServerUrl, type Row, type SparqlClient, type Term } from '../src/core/sparql'
import { expectsProperty, parseStack, type OpName, type StackItem } from '../src/core/stack'
import { formatTime, parseEntity, politeFetch, type WikidataSource } from '../src/core/wikidata'

/** A real Oxigraph, in memory: the same engine as the server. */
class MemoryClient implements SparqlClient {
  store = new oxigraph.Store()
  async select(query: string): Promise<Row[]> {
    const json = this.store.query(query, { results_format: 'json' }) as string
    return JSON.parse(json).results.bindings as Record<string, Term>[]
  }
  async update(update: string) {
    this.store.update(update)
  }
  dump() {
    return this.store.match(null, null, null, null).map(String).sort()
  }
}

const summary = (id: string): Summary => ({ id, labels: { en: `Label ${id}`, fr: `Nom ${id}` }, descriptions: {} })
const wikidata: WikidataSource = {
  search: async () => [],
  linkers: async () => [],
  summaries: async (ids) => ids.map(summary),
  entity: async (id): Promise<Entity> => ({
    ...summary(id), aliases: {}, claims: id === 'Q90' ? [{ property: 'P17', target: 'Q142' }] : [],
  }),
}

let n = 0
const e = (entity: string): StackItem => ({ id: `i${n++}`, kind: 'entity', entity })
const draft = (entity: string, label: string): StackItem => ({
  id: `i${n++}`, kind: 'entity', entity, draft: { label, description: '', lang: 'fr' },
})
const op = (name: OpName, label?: string): StackItem => ({
  id: `i${n++}`, kind: 'op', op: name, text: label ? { label, description: '', lang: 'fr' } : undefined,
})

let client: MemoryClient
let repo: Repository
beforeEach(() => {
  client = new MemoryClient()
  repo = new Repository(client)
})
async function apply(...items: StackItem[]) {
  const check = await checkStack(items, repo, wikidata)
  if (check.error) throw new Error(check.error.code)
  const changes = await buildChanges(check, repo, wikidata)
  await client.update(toUpdate(changes))
  return changes
}
const errorOf = async (...items: StackItem[]) => (await checkStack(items, repo, wikidata)).error?.code

describe('stack grammar', () => {
  it('reads several sentences from bottom to top', () => {
    const { steps, error } = parseStack([
      e('Q1'), e('P6'), e('Q2'), op('addLink'), e('Q3'), op('addJustification'), e('Q4'), op('addJustification'),
      e('Q5'), op('addFavorite'),
    ])
    expect(error).toBeUndefined()
    expect(steps.map((s) => s.type)).toEqual(['addLink', 'addJustification', 'addJustification', 'addFavorite'])
  })
  it('explains what is missing', () => {
    expect(parseStack([e('Q1'), op('addLink')]).error).toMatchObject({ code: 'missingOperands', count: 2 })
    expect(parseStack([op('addJustification')]).error?.code).toBe('missingOperands')
    expect(parseStack([e('Q1'), e('P6'), e('Q2')]).error).toMatchObject({ code: 'missingOperation', count: 3 })
    expect(parseStack([e('Q1'), e('Q6'), e('Q2'), op('addLink')]).error).toMatchObject({ code: 'notProperty', about: ['Q6'] })
  })
  it('does not take a finished link as an operand of the next one', () => {
    const { error } = parseStack([e('Q1'), e('P6'), e('Q2'), op('addLink'), e('P6'), e('Q3'), op('addLink')])
    expect(error).toMatchObject({ code: 'missingOperands', count: 1 })
  })
  it('knows when a property comes next', () => {
    expect(expectsProperty([])).toBe(false)
    expect(expectsProperty([e('Q1')])).toBe(true)
    expect(expectsProperty([e('Q1'), e('P1')])).toBe(false)
    expect(expectsProperty([e('Q1'), e('P1'), e('Q2'), op('addLink'), e('Q3')])).toBe(true)
  })
  it('accepts new nodes on their own', () => {
    expect(parseStack([draft('Na', 'A')]).error).toBeUndefined()
  })
})

describe('applying to a real store', () => {
  it('creates a justified link, readable from both ends', async () => {
    await apply(draft('Nalice', 'Alice "A" \\ Zoé\n'), e('P108'), draft('Nacme', 'ACME'), op('addLink'), draft('Nmail', 'Mail'), op('addJustification'))
    for (const id of ['Nalice', 'Nacme', 'P108']) {
      const [st] = await repo.statementsAbout(id)
      expect(st).toMatchObject({ s: 'Nalice', p: 'P108', o: 'Nacme', justifications: ['Nmail'] })
    }
    expect((await repo.summaries(['Nalice', 'P108'])).map((s) => s.labels.fr).sort()).toEqual(['Alice "A" \\ Zoé\n', 'Nom P108'])
    expect(await repo.search('zoe')).toEqual(['Nalice'])
    expect(await repo.search('A" \\')).toEqual(['Nalice'])
  })

  it('writes the Wikibase shape', async () => {
    await apply(e('Q90'), e('P361'), e('Q46'), op('addLink'))
    const rows = await client.select(`SELECT ?x WHERE {
      <http://www.wikidata.org/entity/Q90> <http://www.wikidata.org/prop/direct/P361> ?x ;
        <http://www.wikidata.org/prop/P361>/<http://www.wikidata.org/prop/statement/P361> ?x }`)
    expect(rows[0].x!.value).toBe('http://www.wikidata.org/entity/Q46')
  })

  it.each([
    ['adding a link', () => [e('Nalice'), e('P108'), e('Q1'), op('addLink'), e('Q9'), op('addJustification')]],
    ['removing a link', () => [e('Nalice'), e('P108'), e('Nacme'), op('removeLink')]],
    ['replacing a link', () => [e('Nalice'), e('P108'), e('Nacme'), op('removeLink'), e('Nalice'), e('P108'), e('Nacme'), op('addLink')]],
    ['editing a node', () => [e('Nalice'), op('editNode', 'Alicia')]],
    ['deleting a node', () => [e('Nalice'), op('deleteNode')]],
    ['deleting a justification', () => [e('Nmail'), op('deleteNode')]],
    ['removing a favorite', () => [e('Nalice'), op('removeFavorite')]],
  ])('undoes exactly: %s', async (_name, items) => {
    await apply(draft('Nalice', 'Alice'), e('P108'), draft('Nacme', 'ACME'), op('addLink'), draft('Nmail', 'Mail'), op('addJustification'))
    await apply(e('Nalice'), op('addFavorite'))
    const before = client.dump()
    const changes = await apply(...items())
    expect(client.dump()).not.toEqual(before)
    const after = client.dump()
    await client.update(toUpdate(invert(changes)))
    expect(client.dump()).toEqual(before)
    await client.update(toUpdate(changes))
    expect(client.dump()).toEqual(after)
  })

  it('leaves nothing behind when a node is deleted', async () => {
    await apply(draft('Nalice', 'Alice'), e('P108'), draft('Nacme', 'ACME'), op('addLink'), draft('Nmail', 'Mail'), op('addJustification'))
    await apply(e('Nmail'), op('deleteNode'))
    expect((await repo.statementsAbout('Nalice'))[0].justifications).toEqual([])
    await repo.touch('Nalice', 'lastVisited', new Date().toISOString())
    await apply(e('Nalice'), op('deleteNode'))
    expect(client.dump().filter((q) => /alice|statement|reference:/.test(q))).toEqual([])
  })

  it('reports each kind of problem', async () => {
    await apply(draft('Na', 'A'), e('P1'), draft('Nb', 'B'), op('addLink'), e('Na'), op('addFavorite'))
    expect(await errorOf(e('Na'), e('P1'), e('Nb'), op('addLink'))).toBe('linkExists')
    expect(await errorOf(e('Q90'), e('P17'), e('Q142'), op('addLink'))).toBe('linkExistsWikidata')
    expect(await errorOf(e('Q90'), e('P17'), e('Q142'), op('removeLink'))).toBe('wikidataLink')
    expect(await errorOf(e('Nb'), e('P1'), e('Na'), op('removeLink'))).toBe('linkNotFound')
    expect(await errorOf(e('Q90'), op('deleteNode'))).toBe('wikidataNode')
    expect(await errorOf(e('Na'), op('addFavorite'))).toBe('alreadyFavorite')
    expect(await errorOf(e('Nb'), op('removeFavorite'))).toBe('notFavorite')
    expect(await errorOf(e('Nzz'), op('addFavorite'))).toBe('nodeMissing')
    expect(await errorOf(e('Na'), op('deleteNode'), e('Na'), e('P2'), e('Nb'), op('addLink'))).toBe('nodeMissing')
    expect(await errorOf(e('Na'), e('P2'), e('Nb'), op('addLink'), e('Na'), op('deleteNode'))).toBe('conflict')
  })
})

describe('app state', () => {
  it('keeps one date per node and replaces documents', async () => {
    await repo.touch('Q1', 'lastVisited', '2026-01-01T00:00:00.000Z')
    await repo.touch('Q1', 'lastVisited', '2026-01-02T00:00:00.125Z')
    await repo.saveDoc('stack', '["a"]')
    await repo.saveDoc('stack', '["b\\"\\n"]')
    const state = await repo.appState()
    expect([...state.visited]).toEqual([['Q1', '2026-01-02T00:00:00.125Z']])
    expect(state.docs.stack).toBe('["b\\"\\n"]')
    await repo.clearHistory('lastVisited')
    expect((await repo.appState()).visited.size).toBe(0)
  })
})

describe('helpers', () => {
  it('normalises server addresses', () => {
    expect(normalizeServerUrl('localhost:9050/')).toBe('http://localhost:9050')
    expect(normalizeServerUrl('192.168.1.4:9050')).toBe('http://192.168.1.4:9050')
    expect(normalizeServerUrl('pc.tail1.ts.net')).toBe('https://pc.tail1.ts.net')
    expect(normalizeServerUrl('/db/')).toBe('/db')
  })
  it('escapes literals', () => {
    expect(literal('a"\\\n', 'fr')).toBe('"a\\"\\\\\\n"@fr')
  })
  it('formats Wikidata dates by precision', () => {
    expect(formatTime('+1952-03-11T00:00:00Z', 11)).toBe('1952-03-11')
    expect(formatTime('+1952-03-00T00:00:00Z', 10)).toBe('1952-03')
    expect(formatTime('-0044-00-00T00:00:00Z', 9)).toBe('-0044')
  })
  it('keeps best-rank claims only', () => {
    const claim = (id: string, rank: 'preferred' | 'normal' | 'deprecated') => ({
      rank, mainsnak: { snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { id } } },
    })
    const entity = parseEntity({ id: 'Q1', claims: { P1: [claim('Q2', 'normal'), claim('Q3', 'preferred')], P2: [claim('Q4', 'normal'), claim('Q5', 'deprecated')] } })
    expect(entity.claims.map((c) => c.target)).toEqual(['Q3', 'Q4'])
  })
})

describe('politeFetch', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it('makes every request wait for Retry-After', async () => {
    vi.useFakeTimers()
    let refusals = 1
    const fetch = vi.fn(async () =>
      refusals-- > 0 ? new Response('', { status: 429, headers: { 'Retry-After': '30' } }) : Response.json('ok'))
    vi.stubGlobal('fetch', fetch)
    const onPause = vi.fn()
    const run = politeFetch(onPause)
    const first = run('a')
    await vi.advanceTimersByTimeAsync(10)
    const second = run('b')
    await vi.advanceTimersByTimeAsync(29_000)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await Promise.all([first, second])).toEqual(['ok', 'ok'])
    expect(onPause).toHaveBeenCalledExactlyOnceWith(30)
  })
})
