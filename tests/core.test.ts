import { readFileSync } from 'node:fs'
import oxigraph from 'oxigraph'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entity, Summary } from '../src/core/model'
import { WikidataCache } from '../src/core/cache'
import { buildChanges, checkStack } from '../src/core/plan'
import { invert, literal, toUpdate } from '../src/core/rdf'
import { Repository } from '../src/core/repository'
import { normalizeServerUrl, type Row, type SparqlClient, type Term } from '../src/core/sparql'
import { expectsOperation, expectsProperty, parseStack, type NodeText, type OpName, type StackItem } from '../src/core/stack'
import { APPOINTMENT, APPOINTMENT_LINKS, isDefaultTitle, layoutDay, monthDays, occurrences, onDay, readAppointments, DATE_LINKS, dueReminders, readJournal, splitDates, type DatedLink } from '../src/core/calendar'
import { describedBy, describeLinks, joinDescription } from '../src/core/describe'
import { isUpcoming, toCalendarFile } from '../src/core/ics'
import { checkReading, documentItems, filePath, nameKey, namesIn, parseAnswer, READING_SCHEMA, readingRequest, type Reading } from '../src/core/document'
import { detailsQuery, placeDetails, readDetails, readableHours } from '../src/core/placeDetails'
import { placePage, readPlace, type RawPlace } from '../src/core/places'
import { origin, OtherSources, readBook, readCompany, readFood, scanned } from '../src/core/sources'
import { nearby } from '../src/core/near'
import { hintsIn, moveMarks, nameForm, touchWord, valueIn, wordsOf } from '../src/core/text'
import { queryTable, runs, toCsv, type TableQuery } from '../src/core/table'
import { readPerson } from '../src/core/people'
import { amountNode, dateNode, dateTimeNode, durationMinutes, placeNode, REMINDERS, reminderNode, specialNode, timeNode } from '../src/core/special'
import { BUILT_IN, fillSlot, instantiate, renew, repeatSlot, slotFor, slotOf, toTemplateItems } from '../src/core/templates'
import { formatTime, parseEntity, parseLinkers, politeFetch, CachedWikidata, linkersQuery, type WikidataSource } from '../src/core/wikidata'

import { PALETTES } from '../src/state/settings'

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
    expect((await repo.summaries(['Nalice', 'P108'])).map((s) => s.labels.fr).sort()).toEqual(['Alice "A" \\ Zoé', 'Nom P108'])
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

describe('templates and special nodes', () => {
  const at = new Date(2026, 11, 28, 14, 30)
  const fill = (items: StackItem[], name: string, entity: string, label?: string) => {
    const key = slotOf(items.find((i) => slotOf(i)?.key.endsWith(`/${name}`))!)!.key
    return fillSlot(items, key, { entity, draft: label ? { label, description: '', lang: 'fr' } : undefined })
  }
  const builtIn = (id: string) => instantiate(BUILT_IN.find((x) => x.id === id)!, 'fr', at)

  it('gives the same node for the same value, with a typed value', () => {
    expect(dateNode('2026-12-28')).toMatchObject({ id: 'Nd20261228', text: { labels: { fr: 'lundi 28 décembre 2026' } } })
    expect(dateNode('2026-02-30')).toBeUndefined()
    expect(dateTimeNode('2026-12-28T14:30')!.text.value!.text).toMatch(/^2026-12-28T14:30:00[+-]\d\d:\d\d$/)
    expect(amountNode('12,5', 'EUR')).toMatchObject({ id: 'Na1250eur', text: { value: { text: '12.50', unit: 'Q4916' }, labels: { fr: '12,50 €' } } })
    expect(amountNode('012', 'EUR')!.id).toBe('Na1200eur')
    expect(amountNode('-1', 'EUR')).toBeUndefined()
    expect(placeNode(48.85661, 2.35222)).toMatchObject({ id: 'Ng13885661823522', text: { value: { text: 'POINT(2.3522 48.8566)' } } })
  })

  it.each(BUILT_IN.map((x) => [x.id, x] as const))('is complete once its required slots are filled: %s', async (_id, tpl) => {
    let items = instantiate(tpl, 'fr', at)
    for (const i of items) {
      if (i.kind !== 'slot' || i.slot.optional) continue
      items = i.slot.type === 'new' || i.slot.type === 'entity'
        ? fillSlot(items, i.slot.key, { entity: `Nx${n++}`, draft: { label: 'X', description: '', lang: 'fr' } })
        : fillSlot(items, i.slot.key, { entity: amountNode('5', 'EUR')!.id, draft: amountNode('5', 'EUR')!.text })
    }
    await apply(...items)
    const used = client.dump().join('\n')
    expect(used).toContain('ontology#Statement')
  })

  it('reports an empty required slot and skips optional ones', async () => {
    let items = builtIn('owed')
    expect((await checkStack(items, repo, wikidata)).error).toMatchObject({ code: 'emptySlot', slot: { name: { fr: 'Qui me doit' } } })
    items = fill(fill(items, 'debtor', 'Nbob', 'Bob'), 'amount', 'Na5000eur', '50 €')
    await apply(...items)
    const debts = await repo.statementsAbout('Nme')
    expect(debts).toHaveLength(1)
    expect((await repo.statementsAbout(debts[0].s)).map((x) => x.p).sort()).toEqual(['P31', 'P585', 'Ramount', 'Rcreditor', 'Rdebtor'])
    // The due date was left empty: its property must not be created for nothing.
    expect(await repo.summaries(['Rduedate'])).toEqual([])
  })

  it('reuses "me" and the date the second time, and undo keeps them', async () => {
    const make = (who: string) => fill(fill(builtIn('owed'), 'debtor', who, who), 'amount', 'Na5000eur', '50 €')
    await apply(...make('Nbob'))
    await apply(e('Nme'), op('editNode', 'Fabien'))
    const before = client.dump()
    const changes = await apply(...make('Neve'))
    expect((await repo.summaries(['Nme']))[0].labels).toEqual({ fr: 'Fabien' })
    expect(await repo.statementsAbout('Nme')).toHaveLength(2)
    await client.update(toUpdate(invert(changes)))
    expect(client.dump()).toEqual(before)
  })

  it('repeats a sentence for several values', async () => {
    let items = fill(builtIn('rdvfull'), 'node', 'Nr', 'Dîner')
    const key = slotOf(items.find((i) => slotOf(i)?.key.endsWith('/who'))!)!.key
    items = fillSlot(items, key, { entity: 'Nbob', draft: { label: 'Bob', description: '', lang: 'fr' } })
    items = repeatSlot(items, key)!
    const second = items.find((i) => i.kind === 'slot' && i.slot.key.startsWith(`${key}+`))!
    items = fillSlot(items, slotOf(second)!.key, { entity: 'Neve', draft: { label: 'Eve', description: '', lang: 'fr' } })
    await apply(...items)
    expect((await repo.statementsAbout('Nr')).filter((x) => x.p === 'P710').map((x) => x.o).sort()).toEqual(['Nbob', 'Neve'])
  })

  it('saves a stack as a template and deletes it', async () => {
    const stack = [draft('Nr', 'Course'), e('P585'), { ...draft('Nd20261228', 'x') }, op('addLink')]
    const ask = new Map(stack.flatMap((i) => (i.kind === 'entity' && i.draft ? [[i.entity, slotFor(i, i.draft.label, 'fr')] as const] : [])))
    const saved = { id: 'abc', name: { fr: 'Course' }, items: toTemplateItems(stack, ask) }
    await repo.saveTemplate('abc', JSON.stringify(saved))
    const read = JSON.parse((await repo.appState()).templates.abc)
    const items = instantiate(read, 'fr', new Date(2027, 0, 5))
    expect(items.map((i) => i.kind)).toEqual(['slot', 'entity', 'entity', 'op'])
    expect(items[2]).toMatchObject({ entity: 'Nd20270105' })
    await repo.deleteTemplate('abc')
    expect((await repo.appState()).templates).toEqual({})
  })

  it('writes without waiting for a Wikidata that does not answer, and copies labels later', async () => {
    vi.useFakeTimers()
    const stuck: WikidataSource = { ...wikidata, summaries: () => new Promise(() => {}), entity: () => new Promise(() => {}) }
    const checking = checkStack([e('Q1'), e('P1'), e('Q2'), op('addLink')], repo, stuck)
    await vi.advanceTimersByTimeAsync(5_000)
    const building = buildChanges(await checking, repo, stuck)
    await vi.advanceTimersByTimeAsync(5_000)
    await client.update(toUpdate(await building))
    vi.useRealTimers()
    expect(await repo.statementsAbout('Q1')).toHaveLength(1)
    expect(await repo.summaries(['Q1'])).toEqual([])
    await apply(e('Q1'), op('addFavorite'))
    expect((await repo.summaries(['Q1']))[0].labels.fr).toBe('Nom Q1')
  })

  it('removes a node from one history only', async () => {
    await repo.touch('Q1', 'lastVisited', '2026-01-01T00:00:00Z')
    await repo.touch('Q1', 'lastStacked', '2026-01-01T00:00:00Z')
    await repo.forgetHistory('Q1', ['lastVisited'])
    const state = await repo.appState()
    expect([state.visited.size, state.stacked.size]).toEqual([0, 1])
  })
})

describe('incoming Wikidata links', () => {
  afterEach(() => vi.unstubAllGlobals())
  const wd = (id: string) => `<http://www.wikidata.org/entity/${id}>`
  /** A tiny Wikidata: Q2 has a name, Q3 has none, and a statement node must be ignored. */
  const load = async () => {
    await client.update(`PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> PREFIX schema: <http://schema.org/>
      INSERT DATA { ${wd('P108')} wikibase:directClaim <http://www.wikidata.org/prop/direct/P108> .
      ${wd('Q2')} <http://www.wikidata.org/prop/direct/P108> ${wd('Q1')} ; rdfs:label "Deux"@fr, "Two"@en, "Zwei"@de ; schema:description "un nombre"@fr .
      ${wd('Q3')} <http://www.wikidata.org/prop/direct/P108> ${wd('Q1')} .
      <http://www.wikidata.org/entity/statement/x> <http://www.wikidata.org/prop/statement/P108> ${wd('Q1')} }`)
    return client.select(linkersQuery('Q1', 50))
  }
  it('reads links and names in one query', async () => {
    const { rows, summaries } = parseLinkers('Q1', await load())
    expect(rows.map((r) => r.s).sort()).toEqual(['Q2', 'Q3'])
    expect(summaries).toEqual([{ id: 'Q2', labels: { fr: 'Deux', en: 'Two' }, descriptions: { fr: 'un nombre' } }])
  })
  it('still answers while the API is paused', async () => {
    const bindings = await load()
    vi.stubGlobal('fetch', async (url: string) => url.startsWith('https://api')
      ? new Response('', { status: 429, headers: { 'Retry-After': '60' } }) : Response.json({ results: { bindings } }))
    const source = new CachedWikidata(() => ({ api: 'https://api', sparql: 'https://sparql' }), new WikidataCache())
    void source.entity('Q1').catch(() => {})
    await new Promise((r) => setTimeout(r, 20))
    expect(await source.linkers('Q1', 50)).toHaveLength(2)
    expect((await source.summaries(['Q2']))[0].labels.fr).toBe('Deux')
  })
})

describe('calendar and journal', () => {
  const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min)
  const link = (node: string, property: string, value?: string, target = 'Nx'): DatedLink => ({ node, property, target, value })
  const starts = (links: DatedLink[], from: Date, to: Date) => occurrences(readAppointments(links), from, to).map((o) => o.start)
  const january = [at(2027, 1, 1), at(2027, 2, 1)] as const

  it('reads appointments and entries created with the templates', async () => {
    const when = at(2026, 12, 28, 14, 30)
    for (const id of ['rdv', 'rdvfull', 'journal']) {
      const items = instantiate(BUILT_IN.find((x) => x.id === id)!, 'fr', when)
      const key = slotOf(items[0])!.key
      const filled = fillSlot(items, key, { entity: id === 'journal' ? 'Nentry' : `N${id}`, draft: { label: id === 'journal' ? 'Journal du lundi 28 décembre 2026' : id, description: 'x', lang: 'fr' } })
      await apply(...filled)
    }
    const list = readAppointments(await repo.dated(APPOINTMENT, APPOINTMENT_LINKS))
    expect(list.map((a) => [a.node, a.start.getTime(), a.open])).toEqual(expect.arrayContaining([['Nrdv', when.getTime(), true], ['Nrdvfull', when.getTime(), true]]))
    expect(list).toHaveLength(2)
    const journal = readJournal(await repo.daily(), when)
    expect(journal.map((d) => [d.day, d.entries.map((x) => x.node), d.appointments.map((x) => x.node), d.others])).toEqual([['2026-12-28', ['Nentry'], ['Nrdv', 'Nrdvfull'], []]])
    // Selecting the day shows them all as well.
    expect(new Set((await repo.statementsAbout('Nd20261228')).map((x) => x.s))).toEqual(new Set(['Nrdv', 'Nrdvfull', 'Nentry']))
    expect(isDefaultTitle('Journal du lundi 28 décembre 2026', '2026-12-28')).toBe(true)
    expect(isDefaultTitle('Une belle journée', '2026-12-28')).toBe(false)
  })
  it('repeats, keeps the local hour, and skips days that do not exist', () => {
    const weekly = [link('A', 'P580', '2026-12-28T14:30:00'), link('A', 'P2257', undefined, 'Q23387')]
    expect(starts(weekly, ...january)).toEqual([4, 11, 18, 25].map((d) => at(2027, 1, d, 14, 30)))
    expect(starts(weekly, at(2030, 7, 1), at(2030, 7, 8))).toEqual([at(2030, 7, 1, 14, 30)])
    const monthly = [link('B', 'P585', '2026-12-31'), link('B', 'P2257', undefined, 'Q5151')]
    expect(starts(monthly, at(2026, 12, 1), at(2027, 6, 1))).toEqual([at(2026, 12, 31), at(2027, 1, 31), at(2027, 3, 31), at(2027, 5, 31)])
    const yearly = [link('C', 'P585', '2024-02-29'), link('C', 'P2257', undefined, 'Q577')]
    expect(starts(yearly, at(2025, 1, 1), at(2029, 1, 1))).toEqual([at(2028, 2, 29)])
    const daily = [link('D', 'P580', '2000-01-01T08:00:00'), link('D', 'P2257', undefined, 'Q573')]
    expect(starts(daily, ...january)).toHaveLength(31)
  })
  it('stops a series at a far end, and takes a near one as the duration', () => {
    const base = [link('A', 'P580', '2027-01-04T10:00:00'), link('A', 'P2257', undefined, 'Q23387')]
    expect(starts([...base, link('A', 'P582', '2027-01-18T10:00:00')], ...january)).toHaveLength(3)
    const [first] = occurrences(readAppointments([...base, link('A', 'P582', '2027-01-04T11:30:00')]), ...january)
    expect([first.end, first.open]).toEqual([at(2027, 1, 4, 11, 30), false])
  })
  it('shows a stay on each of its days, last one included', () => {
    const [stay] = [readAppointments([link('A', 'P580', '2027-01-04'), link('A', 'P582', '2027-01-06')])]
    expect([3, 4, 5, 6, 7].map((d) => onDay(stay, at(2027, 1, d)).length)).toEqual([0, 1, 1, 1, 0])
  })
  it('ignores an unreadable start and an end before the start', () => {
    expect(readAppointments([link('A', 'P580', 'demain'), link('A', 'P585')])).toEqual([])
    expect(readAppointments([link('A', 'P580', '2027-01-04T10:00:00'), link('A', 'P582', '2027-01-04T09:00:00')])[0].open).toBe(true)
  })
  it('shares the width between appointments at the same time only', () => {
    const slot = (n: string, from: string, to: string) => [link(n, 'P580', `2027-01-04T${from}:00`), link(n, 'P582', `2027-01-04T${to}:00`)]
    const list = readAppointments([...slot('A', '09:00', '11:00'), ...slot('B', '10:00', '12:00'), ...slot('C', '11:00', '12:00'), ...slot('D', '14:00', '15:00')])
    expect(layoutDay(list, at(2027, 1, 4)).map((b) => [b.occurrence.node, b.column, b.columns])).toEqual([['A', 0, 2], ['B', 1, 2], ['C', 0, 2], ['D', 0, 1]])
  })
  it('covers a month with whole weeks from Monday', () => {
    expect(monthDays(at(2027, 2, 10))).toHaveLength(28)
    expect(monthDays(at(2026, 12, 28))[0]).toEqual(at(2026, 11, 30))
    expect(monthDays(at(2027, 5, 1))).toHaveLength(42)
  })
  it('orders the journal by day, then by time of writing', () => {
    const entry = (node: string, day: string, created: string): DatedLink[] => [{ ...link(node, 'P585', day), created }, { ...link(node, 'P31', undefined, 'Njournal'), created }]
    const days = readJournal([...entry('A', '2026-12-27', '2026-12-28T10:00:00'), ...entry('B', '2026-12-28', '2026-12-28T12:00:00'), ...entry('C', '2026-12-28', '2026-12-28T09:00:00')])
    expect(days.map((d) => d.entries.map((x) => [x.node, !!x.time]))).toEqual([[['C', true], ['B', true]], [['A', false]]])
  })
  const timed = (n: string, day: string, from?: string, to?: string, last?: string, every?: string) => [
    link(n, 'P580', day), ...(from ? [link(n, 'Rstarttime', `${from}:00`)] : []), ...(to ? [link(n, 'Rendtime', `${to}:00`)] : []),
    ...(last ? [link(n, 'P582', last)] : []), ...(every ? [link(n, 'P2257', undefined, every)] : []),
  ]
  it('joins a day and its times', () => {
    const [a] = readAppointments(timed('A', '2027-01-04', '10:00', '11:30'))
    expect([a.start, a.end, a.open, a.allDay]).toEqual([at(2027, 1, 4, 10), at(2027, 1, 4, 11, 30), false, false])
    const [night] = readAppointments(timed('A', '2027-01-04', '22:00', '06:00'))
    expect(night.end).toEqual(at(2027, 1, 5, 6))
    const [trip] = readAppointments(timed('A', '2027-01-04', '10:00', '09:00', '2027-01-06'))
    expect(trip.end).toEqual(at(2027, 1, 6, 9))
    expect(readAppointments(timed('A', '2027-01-04'))[0]).toMatchObject({ allDay: true, open: false })
  })
  it('keeps the duration of each occurrence when the last day ends the series', () => {
    for (const last of ['2027-01-11', '2027-01-18']) {
      const list = occurrences(readAppointments(timed('A', '2027-01-04', '10:00', '10:30', last, 'Q23387')), ...january)
      expect(list.map((o) => o.end)).toEqual([4, 11, 18].filter((d) => d <= Number(last.slice(-2))).map((d) => at(2027, 1, d, 10, 30)))
    }
    expect(starts(timed('A', '2027-01-04', '22:00', '06:00', undefined, 'Q573'), at(2027, 1, 4), at(2027, 1, 7))).toHaveLength(3)
  })
  it('gathers everything linked to a day, whatever the property', () => {
    const type = (n: string, x: string) => link(n, 'P31', undefined, x)
    const days = readJournal([
      type('Npain', 'Q779072'), link('Npain', 'P585', '2026-12-20'), link('Npain', 'Ramount', '50.00'),
      type('Ndette', 'Q3196867'), link('Ndette', 'P585', '2026-12-01'), link('Ndette', 'Rduedate', '2026-12-20'),
      { ...link('Nfete', 'P793', '2026-12-20'), reverse: true },
      type('Nsport', 'Q2380882'), ...timed('Nsport', '2026-12-13', '18:00', undefined, undefined, 'Q23387'),
    ], at(2026, 12, 28))
    expect(days.map((d) => [d.day, d.appointments.map((x) => x.node), d.others.map((x) => [x.node, x.roles])])).toEqual([
      ['2026-12-20', ['Nsport'], [['Ndette', ['Rduedate']], ['Nfete', ['P793']], ['Npain', []]]],
      ['2026-12-13', ['Nsport'], []],
      ['2026-12-01', [], [['Ndette', []]]],
    ])
  })
  it('separates the day and time of an older appointment, keeping its justification', async () => {
    const old = dateTimeNode('2026-12-28T14:30')!
    await apply(draft('Nold', 'Ancien'), e('P31'), e(APPOINTMENT), op('addLink'), e('Nold'), e('P585'), { ...e(old.id), draft: old.text } as StackItem, op('addLink'), draft('Nmail', 'E-mail'), op('addJustification'))
    const before = readAppointments(await repo.dated(APPOINTMENT, APPOINTMENT_LINKS))
    const known = new Set(['Nold', 'Nmail'])
    const items = splitDates(await repo.dateTimeStatements(APPOINTMENT, DATE_LINKS)).map((i) => (i.kind === 'entity' && known.has(i.entity) ? { ...i, draft: undefined } : i))
    await apply(...items)
    expect(readAppointments(await repo.dated(APPOINTMENT, APPOINTMENT_LINKS))).toEqual(before)
    expect(await repo.dateTimeStatements(APPOINTMENT, DATE_LINKS)).toEqual([])
    expect(await repo.statementsAbout('Nd20261228')).toMatchObject([{ s: 'Nold', p: 'P585', justifications: ['Nmail'] }])
  })
})

describe('people', () => {
  const now = new Date(2026, 11, 29, 10)
  const link = async (...triples: [string, string, string][]) => apply(...triples.flatMap(([s, p, o]) => [e(s), e(p), e(o), op('addLink')]))
  const make = async (template: string, node: string, values: Record<string, string> = {}, when = now) => {
    let items = instantiate(BUILT_IN.find((x) => x.id === template)!, 'fr', when)
    for (const [name, entity] of Object.entries({ node, ...values })) {
      const key = items.map((i) => slotOf(i)?.key).find((k) => k?.endsWith(`/${name}`))!
      items = fillSlot(items, key, { entity, draft: name === 'node' ? { label: node, description: '', lang: 'fr' } : undefined })
    }
    await apply(...items)
  }
  const page = async (id: string) => {
    const { facts, groups } = readPerson(id, await repo.around(id), now)
    return { facts, groups: Object.fromEntries(groups.map((g) => [g.name, g.items.map((i) => i.node)])) }
  }

  it('lists me first, then whoever is human or used as a person', async () => {
    expect(await repo.people()).toEqual(['Nme'])
    await apply(draft('Nbob', 'Bob'), draft('Nalice', 'Alice'), draft('Nteam', 'Team'), draft('Nparty', 'Party'))
    await link(['Nbob', 'P31', 'Q5'], ['Nalice', 'P108', 'Q90'], ['Nteam', 'P31', 'Q43229'], ['Nparty', 'P710', 'Nteam'], ['Nparty', 'P710', 'Q937'])
    const people = await repo.people()
    expect(people[0]).toBe('Nme')
    expect(people.slice(1).sort()).toEqual(['Nalice', 'Nbob', 'Q937'])
  })

  it('gives me what is attributed to nobody, and others what names them', async () => {
    await apply(draft('Nbob', 'Bob'))
    await link(['Nbob', 'P31', 'Q5'], ['Nbob', 'P108', 'Q90'])
    await make('idea', 'Nmine', {}, new Date(2026, 11, 1))
    await make('idea', 'Nlater')
    await make('idea', 'Nhis', { author: 'Nbob' })
    await make('activity', 'Nwalk', { type: 'Q6537379', who: 'Nbob' })
    await make('rdv', 'Nrdv')
    await make('owed', 'Ndebt', { debtor: 'Nbob', amount: 'Q1' })
    const mine = await page('Nme')
    expect(mine).toEqual({ facts: [], groups: { ideas: ['Nlater', 'Nmine'], activities: ['Nwalk'], appointments: ['Nrdv'], money: ['Ndebt'] } })
    expect(await page('Nbob')).toEqual({ facts: [{ property: 'P108', targets: ['Q90'] }], groups: { ideas: ['Nhis'], activities: ['Nwalk'], money: ['Ndebt'] } })
  })

  it('puts the next appointments and the most urgent tasks first', () => {
    const l = (node: string, property: string, target: string, value?: string): DatedLink => ({ node, property, target, value })
    const rdv = (node: string, day: string) => [l(node, 'P31', APPOINTMENT), l(node, 'P585', 'Nd', day)]
    const task = (node: string, day?: string) => [l(node, 'P31', 'Q759676'), ...(day ? [l(node, 'Rduedate', 'Nd', day)] : [])]
    const { groups } = readPerson('Nme', [
      ...rdv('Nold', '2026-10-01'), ...rdv('Nrecent', '2026-12-20'), ...rdv('Nfar', '2027-03-01'), ...rdv('Nsoon', '2026-12-29'),
      ...rdv('Nweekly', '2020-01-03'), l('Nweekly', 'P2257', 'Q23387'),
      ...task('Nsomeday'), ...task('Nnext', '2027-01-10'), ...task('Nlate', '2026-12-01'),
    ], now)
    expect(groups.map((g) => [g.name, g.items.map((i) => i.node)])).toEqual([
      ['appointments', ['Nsoon', 'Nweekly', 'Nfar', 'Nrecent', 'Nold']], ['tasks', ['Nlate', 'Nnext', 'Nsomeday']],
    ])
  })
})

describe('deduced descriptions', () => {
  it('goes on from the own words with the links', () => {
    const names = { ...Object.fromEntries(['P31', 'P710', 'Q5', 'Nb', 'Nc'].map((id) => [id, summary(id)])) }
    const links = [{ p: 'P710', o: 'Nb' }, { p: 'P710', o: 'Nc' }, { p: 'P31', o: 'Q5' }, { p: 'P999', o: 'Nb' }]
    expect(describeLinks(links, names, 'fr')).toBe('Nom Q5 · Nom P710 : Nom Nb, Nom Nc')
    expect(describeLinks(links, names, 'en', ['P31'])).toBe('Label P710: Label Nb, Label Nc')
    expect(describedBy(links)).toEqual(['Q5', 'P710', 'Nb', 'Nc', 'P999', 'Nb'])
    expect([joinDescription('Ami', 'idée'), joinDescription('Fini.', 'idée'), joinDescription('', 'idée'), joinDescription('Ami', '')]).toEqual(['Ami · idée', 'Fini. Idée', 'idée', 'Ami'])
  })
  it('is on unless refused, and the choice can be changed and undone', async () => {
    await apply(draft('Na', 'A'), e('P31'), e('Q5'), op('addLink'))
    const read = async () => (await repo.summaries(['Na'], true))[0]
    expect(await read()).toMatchObject({ links: [{ p: 'P31', o: 'Q5' }] })
    expect((await read()).auto).toBeUndefined()
    const edit = (auto?: false): StackItem => ({ id: `i${n++}`, kind: 'op', op: 'editNode', text: { label: 'A', description: '', lang: 'fr', auto } })
    const before = client.dump()
    const check = await checkStack([e('Na'), edit(false)], repo, wikidata)
    const changes = await buildChanges(check, repo, wikidata)
    await client.update(toUpdate(changes))
    expect((await read()).auto).toBe(false)
    await client.update(toUpdate(invert(changes)))
    expect(client.dump()).toEqual(before)
    await apply(e('Na'), edit(false))
    await apply(e('Na'), edit())
    expect((await read()).auto).toBeUndefined()
    await apply(e('Na'), edit(false))
    await apply(e('Na'), op('deleteNode'))
    expect(client.dump().filter((q) => q.includes('autoDescription'))).toEqual([])
  })
})

describe('reminders', () => {
  const l = (node: string, property: string, value?: string, target = 'Nx'): DatedLink => ({ node, property, target, value })
  const day = (d: number, h = 0, min = 0) => new Date(2026, 11, d, h, min)
  it('gives each delay a typed value that reads back', async () => {
    for (const m of [...REMINDERS, 45, 2880]) expect(durationMinutes(reminderNode(m).text.value!.text)).toBe(m)
    expect(durationMinutes('soon')).toBeUndefined()
    let items = instantiate(BUILT_IN.find((x) => x.id === 'rdv')!, 'fr', day(30, 12, 30))
    const fill = (name: string, entity: string, text: object) => { items = fillSlot(items, items.map((i) => slotOf(i)?.key).find((k) => k?.endsWith(`/${name}`))!, { entity, draft: { label: 'x', description: '', lang: 'fr', ...text } }) }
    fill('node', 'Nlunch', {})
    fill('reminder', 'Nr60', reminderNode(60).text)
    await apply(...items)
    const [a] = readAppointments(await repo.dated(APPOINTMENT, APPOINTMENT_LINKS))
    expect(a.reminders).toEqual([60])
    expect(dueReminders([a], day(30, 11, 29), day(30, 11, 30))).toHaveLength(1)
    expect(dueReminders([a], day(30, 11, 30), day(30, 12))).toHaveLength(0)
  })
  it('follows repetitions, whole days, and tells late ones once', () => {
    const weekly = readAppointments([l('Nw', 'P585', '2020-01-01'), l('Nw', 'Rstarttime', '08:00:00'), l('Nw', 'P2257', undefined, 'Q23387'), l('Nw', 'Rreminder', 'P7D'), l('Nw', 'Rreminder', 'PT15M')])
    expect(dueReminders(weekly, day(29, 12), day(30, 12)).map((o) => o.start)).toEqual([day(30, 8), new Date(2027, 0, 6, 8)])
    const whole = readAppointments([l('Nd', 'P585', '2026-12-30'), l('Nd', 'Rreminder', 'P1D'), l('Nd', 'Rreminder', 'PT0S')])
    expect(dueReminders(whole, day(29, 8, 59), day(29, 9))).toHaveLength(1)
    expect(dueReminders(whole, day(29, 9), day(30, 8, 59))).toHaveLength(0)
    expect(dueReminders(whole, day(28), day(31))).toHaveLength(1)
  })
  it('exports alarms, repetitions and safe texts', () => {
    const list = readAppointments([
      l('Na', 'P585', '2026-12-30'), l('Na', 'Rstarttime', '12:30:00'), l('Na', 'Rendtime', '14:00:00'), l('Na', 'Rreminder', 'PT15M'),
      l('Nb', 'P585', '2026-12-30'), l('Nb', 'Rreminder', 'P1D'), l('Nb', 'P2257', undefined, 'Q23387'), l('Nb', 'P582', '2027-02-01'),
    ])
    const file = toCalendarFile(list, () => ({ label: 'Déjeuner, puis; café', description: 'é'.repeat(60) + '\nfin' }))
    const flat = file.replaceAll('\r\n ', '')
    for (const line of ['DTSTART:20261230T123000', 'DTEND:20261230T140000', 'TRIGGER:-PT15M', 'SUMMARY:Déjeuner\\, puis\\; café', 'DTSTART;VALUE=DATE:20261230', 'DTEND;VALUE=DATE:20261231', 'RRULE:FREQ=WEEKLY;UNTIL=20270201', 'TRIGGER:-PT900M']) expect(flat).toContain(`\r\n${line}\r\n`)
    expect(flat).toContain('é\\nfin')
    expect(file.split('\r\n').every((x) => new TextEncoder().encode(x).length <= 75)).toBe(true)
    expect([day(30, 13), day(31), new Date(2027, 1, 3)].map((now) => list.filter((a) => isUpcoming(a, now)).map((a) => a.node))).toEqual([['Na', 'Nb'], ['Nb'], []])
  })
})

describe('from a text', () => {
  const now = new Date(2026, 11, 31, 10)
  const cut = (text: string) => wordsOf(text).map((w) => text.slice(w.start, w.end))
  it('cuts into words', () => {
    expect(cut('J’ai vu l\'équipe d’ACME, à 14:30 (84,60 €) aujourd’hui. a.b@c.fr')).toEqual(['J’', 'ai', 'vu', 'l\'', 'équipe', 'd’', 'ACME', 'à', '14:30', '84,60', '€', 'aujourd’hui', 'a.b@c.fr'])
  })
  it('reads values as people write them', () => {
    const read = (x: string, lang: 'fr' | 'en' = 'fr') => valueIn(x, lang, now)?.id
    expect(['31/12/2026', '1er janvier 2027', '5 mars', 'demain', 'Aujourd’hui', '14h30', '9 h', '84,60 €', '1 250 euros', 'moi'].map((x) => read(x)))
      .toEqual(['Nd20261231', 'Nd20270101', 'Nd20260305', 'Nd20270101', 'Nd20261231', 'Nh1430', 'Nh0900', 'Na8460eur', 'Na125000eur', 'Nme'])
    expect([read('March 5, 2027', 'en'), read('$1,250', 'en')]).toEqual(['Nd20270305', 'Na125000usd'])
    expect(['12', 'mars', '45/13/2026', '3 pommes', '25h00', 'constructor'].map((x) => read(x))).toEqual(Array(6).fill(undefined))
  })
  it('finds the longest known names', () => {
    const text = 'Claire Martin voit Claire le 5 mars.'
    const names = new Map([[nameForm('Claire Martin'), ['Nc']], [nameForm('claire'), ['Nx']]])
    expect(hintsIn(text, names, 'fr', now).map((h) => [text.slice(h.start, h.end), h.value?.id ?? h.ids[0]])).toEqual([['Claire Martin', 'Nc'], ['Claire', 'Nx'], ['5 mars', 'Nd20260305']])
  })
  it('extends, shortens and restarts the choice', () => {
    const words = wordsOf('un deux trois quatre')
    const [a, b, c, d] = words
    const ab = touchWord(words, a, b)!
    expect(ab).toEqual({ start: a.start, end: b.end })
    expect(touchWord(words, ab, c)).toEqual({ start: a.start, end: c.end })
    expect(touchWord(words, ab, b)).toEqual(a)
    expect(touchWord(words, ab, a)).toEqual(b)
    expect(touchWord(words, a, a)).toBeUndefined()
    expect(touchWord(words, a, d)).toEqual(d)
  })
  it('keeps marks on their words while the text changes', () => {
    const marks = [{ start: 0, end: 3 }, { start: 8, end: 12 }]
    expect(moveMarks('Bob voit ACME', 'Bob revoit ACME', [marks[0], { start: 9, end: 13 }])).toEqual([marks[0], { start: 11, end: 15 }])
    expect(moveMarks('Bob voit', 'Rob voit', [marks[0]])).toEqual([])
  })
})

describe('places', () => {
  const raw: RawPlace = { osm_type: 'node', osm_id: 703432291, lat: '48.8554814', lon: '2.3604077', name: '', display_name: '10, Rue de Rivoli, Paris', address: { house_number: '10', road: 'Rue de Rivoli', city: 'Paris', postcode: '75004', country: 'France' } }
  it('reads an address, a shop, and prefers Wikidata', () => {
    expect(readPlace(raw, 'fr')).toEqual({ entity: 'Non703432291', draft: { label: '10 Rue de Rivoli, Paris', description: '10 Rue de Rivoli, 75004 Paris, France', lang: 'fr', place: { lat: 48.8554814, lon: 2.3604077 } } })
    expect(readPlace({ ...raw, name: 'Chez Léon' }, 'fr')?.draft?.label).toBe('Chez Léon')
    expect(readPlace({ ...raw, extratags: { wikidata: 'Q243' } }, 'fr')).toMatchObject({ entity: 'Non703432291', same: 'Q243' })
    expect(readPlace({ ...raw, extratags: { wikidata: 'Q1;Q2' } }, 'fr')?.same).toBeUndefined()
    expect(readPlace({ ...raw, osm_type: 'other' }, 'fr')).toBeUndefined()
    expect([placePage('Now5013364'), placePage('Nabc')]).toEqual(['https://www.openstreetmap.org/way/5013364', undefined])
  })
  it('is written once, read back and deleted whole', async () => {
    const { entity, draft: text } = readPlace(raw, 'fr')!
    const place = (): StackItem => ({ id: `i${n++}`, kind: 'entity', entity, draft: text })
    await apply(draft('Nrdv', 'RDV'), e('P276'), place(), op('addLink'))
    const before = client.dump().length
    await apply(place(), e('P17'), e('Q142'), op('addLink'))
    expect(client.dump().filter((q) => q.includes('asWKT'))).toHaveLength(1)
    expect(client.dump().length).toBeGreaterThan(before)
    expect((await repo.summaries([entity]))[0].place).toEqual({ lat: 48.8554814, lon: 2.3604077 })
    expect(client.dump().some((q) => q.includes('exactMatch') && q.includes('openstreetmap.org/node/703432291'))).toBe(true)
    await apply(e(entity), op('deleteNode'))
    expect(client.dump().filter((q) => q.includes(entity) || q.includes('703432291'))).toEqual([])
  })
  it('asks once for the same text', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify([raw, raw])))
    vi.stubGlobal('fetch', fetch)
    const osm = new OtherSources(() => 'https://sparql.test')
    expect(await osm.search('osm', ' Rivoli ', 'fr')).toHaveLength(1)
    await osm.search('osm', 'Rivoli', 'fr')
    await osm.search('osm', '  ', 'fr')
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})

describe('practical information of a place', () => {
  const rows = (s: string, tags: Record<string, string>, base = 'https://www.openstreetmap.org/wiki/Key:') => Object.entries(tags).map(([k, v]) => ({
    s: { type: 'uri' as const, value: `https://www.openstreetmap.org/${s}` }, p: { type: 'uri' as const, value: k === 'timestamp' ? 'https://www.openstreetmap.org/meta/timestamp' : base + k }, o: { type: 'literal' as const, value: v },
  }))
  it('reads both services, and keeps the best described element', () => {
    const tags = { opening_hours: 'Tu-Su 07:15-18:00; PH off', 'contact:phone': '+33 1 45 79 11 49', website: 'www.poilane.com', wheelchair: 'yes', timestamp: '2026-08-22T14:06:11Z' }
    for (const base of ['https://www.openstreetmap.org/wiki/Key:', 'https://wiki.openstreetmap.org/wiki/Key:']) {
      expect(readDetails([...rows('way/2', { phone: '1' }, base), ...rows('node/1', tags, base)], 'X', 'fr')).toEqual({
        page: 'https://www.openstreetmap.org/node/1', site: 'X', changed: '2026-08-22', rows: [
          { detail: 'hours', value: 'mar-dim 07:15-18:00\nfériés fermé' }, { detail: 'phone', value: '+33 1 45 79 11 49', url: 'tel:+33145791149' },
          { detail: 'website', value: 'www.poilane.com', url: 'https://www.poilane.com/' }, { detail: 'wheelchair', value: 'oui' },
        ],
      })
    }
    expect(readDetails([], 'X', 'fr')).toBeUndefined()
    expect(readableHours('Jun 21-Sep 02: 09:00-00:45; Dec 09:00-12:00', 'fr')).toBe('21 juin-2 sept.: 09:00-00:45\ndéc. 09:00-12:00')
    expect(readableHours('Mar-Oct: Tu,Th 10:00-12:00; Jul 14,May 01 off', 'fr')).toBe('mars-oct.: mar, jeu 10:00-12:00\n14 juil., 1 mai fermé')
    expect(readableHours('Mar-Oct: Mo-Fr 09:00-12:00', 'en')).toBe('Mar-Oct: Mon-Fri 09:00-12:00')
  })
  it('never makes a link of anything but the web', () => {
    const website = (v: string) => readDetails(rows('node/1', { website: v }), 'X', 'fr')!.rows[0].url
    expect([website('javascript:alert(1)'), website('data:text/html,x')]).toEqual([undefined, undefined])
  })
  it('asks by page or by Wikidata id, and falls back on the other service', async () => {
    expect(detailsQuery('Non1')).toContain('<https://www.openstreetmap.org/node/1>')
    expect(detailsQuery('Q243')).toContain('"Q243"')
    expect(detailsQuery('Nalice')).toBeUndefined()
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      return url.includes('qlever') ? new Response('{}', { status: 429 }) : new Response(JSON.stringify({ results: { bindings: rows('node/1', { phone: '12' }) } }))
    }))
    expect((await placeDetails('Non1', 'fr'))?.site).toBe('Sophox')
    await placeDetails('Non1', 'fr')
    expect(urls).toHaveLength(2)
    vi.unstubAllGlobals()
  })
})

describe('other sources', () => {
  const company = { siren: '324445030', nom_complet: 'POILANE', etat_administratif: 'A', siege: { adresse: '8 RUE DU CHERCHE-MIDI 75006 PARIS', latitude: '48.85', longitude: '2.32' } }
  const bindings = (...rows: [string, string][]) => ({ results: { bindings: rows.map(([v, e]) => ({ v: { type: 'literal', value: v }, e: { type: 'uri', value: `http://www.wikidata.org/entity/${e}` } })) } })
  const answer = (json: unknown, status = 200) => new Response(JSON.stringify(json), { status })
  it('reads companies, books and food', () => {
    expect(readCompany(company, 'fr')).toEqual({ entity: 'Nc324445030', draft: { label: 'POILANE', lang: 'fr', description: 'Entreprise, 8 RUE DU CHERCHE-MIDI 75006 PARIS, SIREN 324445030', place: { lat: 48.85, lon: 2.32 } } })
    expect(readCompany({ ...company, etat_administratif: 'C', siege: { latitude: null, longitude: null } }, 'fr')?.draft).toEqual({ label: 'POILANE', lang: 'fr', description: 'Entreprise, fermée, SIREN 324445030' })
    expect(readCompany({ ...company, nom_complet: null }, 'fr')).toBeUndefined()
    const book = { key: '/works/OL10263W', title: 'The Little Prince', author_name: ['A. de Saint-Exupéry'], first_publish_year: 1943, editions: { docs: [{ title: 'Le petit prince', language: ['fre'] }] } }
    expect(readBook(book, 'fr')).toEqual({ entity: 'Nb10263w', draft: { label: 'Le petit prince', lang: 'fr', description: 'Livre, A. de Saint-Exupéry, 1943' } })
    expect(readBook(book, 'en')?.draft.label).toBe('The Little Prince')
    expect(readFood({ code: '3017620422003', product_name: 'Nutella', brands: ['xx:ferrero', 'xx:Ferrero'], quantity: '400 g', nutriscore_grade: 'e' }, 'fr')?.draft.description).toBe('Produit alimentaire, Ferrero, 400 g, Nutri-Score E')
    expect(readFood({ code: '3017620422003', brands: 'Ferrero, Nutella', nutriscore_grade: 'unknown', product_name: 'x' }, 'en')?.draft.description).toBe('Food product, Ferrero, Nutella')
    expect(readFood({ code: '12"} x', product_name: 'x' }, 'fr')).toBeUndefined()
  })
  it('keeps the page, without a position too, and deletes it', async () => {
    expect(origin('Nc324445030')?.page).toBe('https://annuaire-entreprises.data.gouv.fr/entreprise/324445030')
    expect(origin('Nb10263w')?.page).toBe('https://openlibrary.org/works/OL10263W')
    expect([origin('Nalice'), origin('Q42')]).toEqual([undefined, undefined])
    const food = readFood({ code: '3017620422003', product_name: 'Nutella' }, 'fr')!
    await apply({ id: `i${n++}`, kind: 'entity', entity: food.entity, draft: food.draft }, e('P31'), e('Q2095'), op('addLink'))
    expect(client.dump().some((q) => q.includes('exactMatch') && q.includes('openfoodfacts.org/product/3017620422003'))).toBe(true)
    await apply(e(food.entity), op('deleteNode'))
    expect(client.dump().filter((q) => q.includes('3017620422003'))).toEqual([])
  })
  it('prefers a sure Wikidata entity, and does without an answer', async () => {
    const urls: string[] = []
    let wikidata = () => answer(bindings(['324445030', 'Q1'], ['111111111', 'Q2'], ['111111111', 'Q3']))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      return url.startsWith('https://sparql.test') ? wikidata() : answer({ results: [company, { ...company, siren: '111111111' }] })
    }))
    const all = new OtherSources(() => 'https://sparql.test')
    expect((await all.search('companies', '324 445 030', 'fr')).map((f) => f.same)).toEqual(['Q1', undefined])
    expect(urls[0]).toContain('q=324445030&')
    wikidata = () => answer({}, 500)
    expect((await all.search('companies', 'poilane', 'fr')).map((f) => f.same)).toEqual([undefined, undefined])
    expect(await all.search('companies', 'ab', 'fr')).toEqual([])
    vi.unstubAllGlobals()
  })
  it('tells books from products, and refuses a bad reading', () => {
    expect(scanned('9782070612758')).toEqual({ source: 'books', text: '9782070612758' })
    expect(scanned('3017620422003')?.source).toBe('food')
    expect(scanned('80050698')?.source).toBe('food')
    expect(scanned('062020003843')?.source).toBe('food')
    expect([scanned('3017620422004'), scanned('123'), scanned('https://x.org')]).toEqual([undefined, undefined, undefined])
  })
  it('reads a barcode, and an unknown one', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      return answer({ status: 0 }, 404)
    }))
    expect(await new OtherSources(() => '').search('food', '3017620422003', 'fr')).toEqual([])
    expect(urls[0]).toContain('/api/v2/product/3017620422003?')
    vi.unstubAllGlobals()
  })
})

describe('search by proximity', () => {
  it('ranks by shared links, and explains them', async () => {
    await apply(draft('Nbob', 'Bob'), e('P108'), draft('Nacme', 'ACME'), op('addLink'), draft('Nalice', 'Alice'), e('P108'), e('Nacme'), op('addLink'))
    await apply(e('Nbob'), e('P31'), e('Q5'), op('addLink'), e('Nalice'), e('P31'), e('Q5'), op('addLink'), draft('Nzoe', 'Zoé'), e('P31'), e('Q5'), op('addLink'))
    await apply(e('Nbob'), e('P26'), draft('Neve', 'Eve'), op('addLink'), draft('Nmail', 'Mail'), op('addJustification'))
    const links = await repo.links()
    const both = nearby(['Nbob', 'Nalice'], links)
    expect(both.map((x) => x.id)).toEqual(['Nacme', 'Q5', 'Nzoe', 'Neve', 'Nmail'])
    expect(both[0].paths).toEqual([{ from: 'Nbob', p: 'P108' }, { from: 'Nalice', p: 'P108' }])
    expect(both.find((x) => x.id === 'Nmail')!.paths).toEqual([{ from: 'Nbob', p: undefined }])
    expect(nearby(['Nbob'], links).find((x) => x.id === 'Nalice')!.paths).toEqual([{ from: 'Nbob', via: 'Nacme' }])
    expect(nearby(['Nbob'], links, 1).map((x) => x.id)).not.toContain('Nalice')
    expect(nearby([], links)).toEqual([])
    expect((await repo.labels()).find((x) => x.id === 'Nacme')?.label).toBe('ACME')
  })
  it('goes through dates without listing them', async () => {
    const day = dateNode('2026-12-31')!
    const on = (): StackItem => ({ id: `i${n++}`, kind: 'entity', entity: day.id, draft: day.text })
    await apply(draft('Na1', 'A'), e('P585'), on(), op('addLink'), draft('Nb1', 'B'), e('P585'), on(), op('addLink'))
    expect(nearby(['Na1'], await repo.links())).toMatchObject([{ id: 'Nb1', paths: [{ from: 'Na1', via: day.id }] }])
  })
})

describe('isolated nodes', () => {
  const special = (x: { id: string; text: NodeText }): StackItem => ({ id: `i${n++}`, kind: 'entity', entity: x.id, draft: x.text })
  const day = dateNode('2026-12-31')!, other = dateNode('2026-12-30')!, fee = amountNode('25', 'EUR')!
  beforeEach(async () => {
    await apply(draft('Nrdv', 'RDV'), e('P710'), draft('Ndoc', 'Médecin'), op('addLink'), draft('Nmail', 'Mail'), op('addJustification'))
    await apply(e('Nrdv'), e('P585'), special(day), op('addLink'), e('Nrdv'), draft('Ramount', 'montant'), special(fee), op('addLink'))
    await apply(e('Nrdv'), e('P276'), draft('Nplace', 'Cabinet'), op('addLink'), e('Nrdv'), e('P50'), draft('Nme', 'Moi'), op('addLink'))
    await apply(draft('Nnote', 'Note'), e('P585'), e(day.id), op('addLink'), e('Nnote'), e('P1'), e('Q1'), op('addLink'), e('Nplace'), op('addJustification'))
  })
  it('announces what a deletion leaves alone, and clears unused values', async () => {
    const check = await checkStack([e('Nrdv'), op('deleteNode')], repo, wikidata)
    // The day and the place are used by the note; "me" always stays.
    expect(check.isolated.sort()).toEqual(['Ndoc', 'Nmail'])
    expect(check.cleared).toEqual([fee.id])
    const before = client.dump()
    const changes = await apply(e('Nrdv'), op('deleteNode'), e('Ndoc'), op('deleteNode'))
    const ids = async () => (await repo.table()).isolated.map((r) => r.s)
    expect(await ids()).toEqual(['Nmail'])
    expect(await repo.summaries([fee.id])).toEqual([])
    await client.update(toUpdate(invert(changes)))
    expect(client.dump()).toEqual(before)
  })
  it('follows the rest of the stack', async () => {
    const all = await checkStack([e('Nrdv'), op('deleteNode'), e('Nnote'), op('deleteNode')], repo, wikidata)
    expect(all.isolated.sort()).toEqual(['Ndoc', 'Nmail', 'Nplace'])
    expect(all.cleared.sort()).toEqual([day.id, fee.id].sort())
    const used = await checkStack([e('Nrdv'), op('deleteNode'), e('Ndoc'), e('Ramount'), e(fee.id), op('addLink')], repo, wikidata)
    expect([used.isolated, used.cleared]).toEqual([['Nmail'], []])
    await apply(e(fee.id), op('addFavorite'))
    expect((await checkStack([e('Nrdv'), op('deleteNode')], repo, wikidata)).cleared).toEqual([])
  })
  it('writes a cleared value again when it is needed', async () => {
    await apply(e('Nrdv'), op('deleteNode'))
    await apply(e('Nnote'), e('Ramount'), e(fee.id), op('addLink'), e('Nnote'), e('P1'), e(other.id), op('addLink'))
    expect((await repo.summaries([fee.id, other.id])).map((s) => s.labels.fr).sort()).toEqual([fee.text.label, other.text.label].sort())
    for (const x of [day, fee, timeNode('09:05')!, dateTimeNode('2026-12-31T08:30')!, reminderNode(60), amountNode('0,5', 'CHF')!]) expect(specialNode(x.id)).toEqual(x)
    expect(specialNode('Nd20261399')).toBeUndefined()
    expect(specialNode('Nabc')).toBeUndefined()
  })
})

describe('table', () => {
  const q = (more: Partial<TableQuery> = {}): TableQuery => ({ text: '', filters: {}, sort: 's', down: false, ...more })
  it('lists what was added, and nothing of the application state', async () => {
    const described: StackItem = { id: 'd', kind: 'entity', entity: 'Nbob', draft: { label: 'Bob', description: 'Ami, "vieux"', lang: 'fr' } }
    await apply(described, e('P108'), e('Q90'), op('addLink'), e('Q142'), op('addJustification'))
    await apply(draft('Nalone', 'Élan'))
    const amount = (text: string) => { const x = amountNode(text, 'EUR')!; return { id: `a${n++}`, kind: 'entity', entity: x.id, draft: x.text } as StackItem }
    await apply(e('Nbob'), draft('Ramount', 'montant'), amount('1250'), op('addLink'), e('Nbob'), e('Ramount'), amount('90'), op('addLink'))
    await apply(e('Nbob'), op('addFavorite'))
    await repo.touch('Nbob', 'lastVisited', new Date().toISOString())
    const table = await repo.table()
    const nameOf = (id: string) => table.names.get(id)?.fr ?? id
    const read = (more?: Partial<TableQuery>) => queryTable(table, q(more), nameOf, 'fr').map((r) => `${nameOf(r.s)} | ${nameOf(r.p)} | ${nameOf(r.o)}`)
    expect(read()).toEqual([
      'Bob | description | Ami, "vieux"', 'Bob | montant | 90 €', 'Bob | montant | 1250 €'.replace('1250', table.names.get('Na125000eur')!.fr.replace(' €', '')), 'Bob | Nom P108 | Nom Q90', 'Élan | name | Élan',
    ])
    expect(table.rows.every((r) => r.added)).toBe(true)
    expect(read({ text: 'elan' })).toHaveLength(1)
    expect(read({ text: 'bob q142' })).toEqual(['Bob | Nom P108 | Nom Q90'])
    expect(read({ filters: { p: 'Ramount' }, sort: 'o', down: true })[0]).toContain('250')
    expect(read({ filters: { s: 'Nalone', p: 'P108' } })).toEqual([])
    expect(read({ sort: 's', down: true })[0]).toBe('Élan | name | Élan')
    const rows = queryTable(table, q(), nameOf, 'fr')
    expect(runs(rows, 's')).toEqual([4, 0, 0, 0, 1])
    expect(runs(rows, 'p')).toEqual([1, 2, 0, 1, 1])
    expect(runs(rows, 'added')).toEqual([1, 1, 1, 1, 1])
    expect(toCsv(rows.slice(0, 1), nameOf, ['a'])).toMatch(/^a\r\nBob,description,"Ami, ""vieux""",Nbob,description,,\d{4}-/)
  })
})

describe('documents', () => {
  const file = { path: '2026/a.pdf', type: 'application/pdf' }
  const doc = 'Nf0123456789abcdef01234567'
  const reading: Reading = checkReading({
    kind: 'invoice', title: 'Facture EDF', details: 'N° 42.', warnings: ['Total flou', 3],
    facts: [
      { name: 'date', value: '2026-12-12', uncertain: false }, { name: 'issuer', value: 'EDF', uncertain: false }, { name: 'issuer', value: 'edf', uncertain: false },
      { name: 'recipient', value: 'M. BOYER Fabrice', uncertain: true }, { name: 'amount', value: '80 PLN', uncertain: false }, { name: 'nonsense', value: 'x' }, 'junk',
    ],
    subjects: [
      { kind: 'payment', name: 'Payer EDF', details: '', facts: [{ name: 'amount', value: '123.45 EUR', uncertain: false }, { name: 'dueDate', value: '2027-01-05', uncertain: false }, { name: 'issuer', value: 'EDF' }] },
      { kind: 'treatment', name: '', facts: [] },
    ],
  })
  it('keeps only what has the expected form', () => {
    expect(reading.facts).toHaveLength(5)
    expect(reading.subjects).toHaveLength(1)
    expect(reading.warnings).toEqual(['Total flou'])
    expect(() => checkReading('no')).toThrow()
    expect(checkReading({ kind: 'toString', facts: [{ name: 'constructor', value: 'x' }] })).toMatchObject({ kind: 'other', facts: [] })
    expect(nameKey('Dr BOYER Fabrice')).toBe(nameKey('Fabrice Boyer'))
    expect(namesIn(reading)).toEqual(new Map([['EDF', true], ['edf', true], ['M. BOYER Fabrice', false]]))
    // Every object of the schema must be closed and complete.
    const closed = (v: unknown): boolean => {
      if (typeof v !== 'object' || v === null) return true
      const { type, properties, required, additionalProperties } = v as Record<string, unknown>
      return Object.values(v).every(closed) && (type !== 'object' || (additionalProperties === false && String(required) === String(Object.keys(properties as object))))
    }
    expect(closed(READING_SCHEMA)).toBe(true)
  })
  it('becomes a stack justified by the document, with its file', async () => {
    const items = documentItems(reading, doc, file, (name) => (nameKey(name) === 'edf' ? { entity: 'Q42' } : undefined), 'fr')
    await apply(...items)
    const about = await repo.statementsAbout(doc)
    const links = about.filter((x) => x.s === doc).map((x) => `${x.p} ${x.o}`).sort()
    const person = about.find((x) => x.p === 'P1817')!.o
    expect(links).toEqual([`P1817 ${person}`, 'P31 Q190581', 'P585 Nd20261212', 'Rissuer Q42'])
    const payment = about.find((x) => x.p === 'P1343')!.s
    const task = (await repo.statementsAbout(payment)).filter((x) => x.s === payment)
    expect(task.filter((x) => x.justifications.includes(doc)).map((x) => `${x.p} ${x.o}`).sort()).toEqual(['Ramount Na12345eur', 'Rduedate Nd20270105', 'Rissuer Q42'])
    const [summary] = await repo.summaries([doc])
    expect(summary).toMatchObject({ file, labels: { fr: 'Facture EDF' }, descriptions: { fr: 'N° 42. Montant : 80 PLN.' } })
    await apply(e(doc), op('deleteNode'))
    expect(await repo.summaries([doc])).toEqual([])
    expect((await repo.client.select('SELECT * { ?s <urn:knl:ontology:file> ?o }'))).toEqual([])
  })
  it('can be corrected or emptied field by field', () => {
    let items = documentItems(reading, doc, file, () => undefined, 'fr')
    const keyOf = (id: string) => items.flatMap((i) => (i.kind === 'entity' && i.entity === id && i.slot ? [i.slot.key] : []))[0]
    // The issuer is asked once for both subjects.
    const issuers = items.filter((i) => i.kind === 'entity' && i.draft?.label === 'EDF')
    expect(new Set(issuers.map((i) => slotOf(i)!.key)).size).toBe(1)
    items = fillSlot(items, slotOf(issuers[0])!.key)
    items = fillSlot(items, keyOf('Nd20270105')!)
    const { steps, error } = parseStack(items)
    expect(error).toBeUndefined()
    const p = steps.flatMap((x) => (x.type === 'addLink' ? [x.triple.p] : []))
    expect(p).not.toContain('Rissuer')
    expect(p).not.toContain('Rduedate')
    expect(p).toContain('Ramount')
  })
  it('can go through a conversation, by copy and paste', async () => {
    const request = readingRequest('fr', 'Total : 80 EUR', [{ label: 'Bob', description: 'Ami de fac' }])
    expect(request).toContain('- Bob (Ami de fac)')
    expect(request).toContain('<document>\nTotal : 80 EUR\n</document>')
    expect(request).toMatch(/KIND is one of: invoice \| receipt/)
    expect(readingRequest('en', '', [])).toMatch(/attached to this message\.$/)
    const answer = '{"kind":"invoice","title":"Facture","facts":[{"name":"amount","value":"80 EUR"}],"subjects":[]}'
    expect(parseAnswer(`Voici :\n\`\`\`json\n${answer}\n\`\`\`\nBonne journée`)).toMatchObject({ kind: 'invoice', title: 'Facture', facts: [{ name: 'amount' }] })
    for (const bad of ['', 'Bonjour', '{"a":1}', answer.slice(0, 40)]) expect(() => parseAnswer(bad)).toThrow()
    await apply(...documentItems(reading, doc, file, () => undefined, 'fr'))
    const names = (await repo.names()).map((n) => n.label)
    expect(names).toEqual(expect.arrayContaining(['Payer EDF', 'EDF']))
    expect(names).not.toContain('Facture EDF')
    expect(names.some((n) => /2026|123/.test(n))).toBe(false)
  })
  it('names files safely', () => {
    expect(filePath('Facture n° 42 / Été', '2026-12-12', 'abcdef0123', 'pdf')).toBe('2026/2026-12-12-facture-n-42-ete-abcdef01.pdf')
    expect(filePath('../..', 'x', 'abcdef0123', 'jpg', new Date('2026-05-04T12:00Z'))).toBe('2026/2026-05-04-document-abcdef01.jpg')
  })
})

describe('next move', () => {
  it('offers operations once there is something to use', () => {
    const triple = [e('Q1'), e('P6'), e('Q2')]
    const link: StackItem = { id: 'l', kind: 'statement', statement: { id: 's1', s: 'Q1', p: 'P6', o: 'Q2', justifications: [] } }
    expect([[], triple.slice(0, 1), triple.slice(0, 2), triple, [...triple, op('addLink')], [...triple, op('addLink'), ...triple], [link], [link, e('Q3')]].map(expectsOperation))
      .toEqual([false, false, false, true, false, true, true, true])
  })
})

/** Readable text in every colour theme (WCAG AA). */
describe('colour themes', () => {
  const css = (name: string) => readFileSync(`src/ui/${name}.css`, 'utf8')
  const colours = (text: string, side: 1 | 2) => Object.fromEntries([...text.matchAll(/--(\w+): light-dark\((#\w{6}), (#\w{6})\)/g)].map((m) => [m[1], m[1 + side]]))
  const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
  const contrast = (a: string, b: string) => {
    const [x, y] = [light(a), light(b)].sort((m, n) => n - m)
    return (x + 0.05) / (y + 0.05)
  }
  const blocks = [...css('palettes').matchAll(/\[data-palette='(\w+)'\] \{([^}]*)\}/g)]
  it('has a block for each choice', () => expect(blocks.map((b) => b[1])).toEqual([...PALETTES]))
  it.each(blocks.map((b) => [b[1], b[2]]))('%s', (_, block) => {
    for (const side of [1, 2] as const) {
      const c = { ...colours(css('styles'), side), ...colours(block, side) }
      const weak = ['bg', 'surface'].flatMap((under) => ['ink', 'muted', 'view', 'stack', 'stackable', 'link', 'tool', 'error', 'template']
        .filter((x) => contrast(c[x], c[under]) < 4.5).map((x) => `${x} on ${under}: ${contrast(c[x], c[under]).toFixed(2)}`))
      expect(weak).toEqual([])
    }
  })
})

describe('applied stacks', () => {
  it('keeps the latest ones, apart from the state read at each start', async () => {
    for (let i = 0; i < 5; i++) await repo.saveApplied(`s${i}`, `2026-12-2${i}T10:00:00Z`, `[${i}]`, 3)
    expect((await repo.applied()).map((x) => x.json)).toEqual(['[4]', '[3]', '[2]'])
    expect(await repo.appState()).toMatchObject({ docs: {}, templates: {} })
    await repo.forgetApplied('s3')
    expect((await repo.applied()).map((x) => x.id)).toEqual(['s4', 's2'])
    await repo.forgetApplied()
    expect(client.dump()).toEqual([])
  })
  it('serves again: a new appointment on the same day, with the same people', async () => {
    let items = instantiate(BUILT_IN.find((x) => x.id === 'rdvfull')!, 'fr', new Date(2026, 11, 28, 14, 30))
    const keyOf = (name: string) => items.flatMap((i) => slotOf(i)?.key ?? []).find((k) => k.endsWith(`/${name}`))!
    items = fillSlot(items, keyOf('node'), { entity: 'Nrdv', draft: { label: 'Dentiste', description: '', lang: 'fr' } })
    items = fillSlot(items, keyOf('who'), { entity: 'Nbob', draft: { label: 'Bob', description: '', lang: 'fr' } })
    await apply(...items)
    const known = new Set((await repo.summaries(items.flatMap((i) => (i.kind === 'entity' ? [i.entity] : [])))).map((x) => x.id))
    const again = renew(items, (id) => known.has(id))
    expect(new Set([...again, ...items].map((i) => i.id)).size).toBe(2 * items.length)
    await apply(...again)
    const list = readAppointments(await repo.dated(APPOINTMENT, APPOINTMENT_LINKS))
    expect(list).toHaveLength(2)
    expect(list.map((a) => a.people)).toEqual([['Nbob'], ['Nbob']])
    // Undone or deleted since: the same node comes back.
    expect(renew(items, () => false).filter((i) => i.kind === 'entity' && i.entity === 'Nrdv').length).toBeGreaterThan(0)
  })
})
