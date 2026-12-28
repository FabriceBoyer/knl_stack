import type { WikidataCache } from './cache'
import { isWikidata, type Claim, type Entity, type EntityId, type Lang, type Summary, type Texts, type Triple } from './model'
import { idOf } from './rdf'
import { HttpError, type Row } from './sparql'

/**
 * Everything the app needs from Wikidata. Implement it again to replace the
 * public services entirely, for instance with a local QLever instance.
 */
export interface WikidataSource {
  search(text: string, lang: Lang): Promise<Summary[]>
  summaries(ids: EntityId[]): Promise<Summary[]>
  entity(id: EntityId): Promise<Entity | undefined>
  linkers(id: EntityId, limit: 50 | 500): Promise<Triple[]>
}

const LANGS = 'fr|en|mul'

/* ---------- Raw API shapes (only what is read) ---------- */
interface RawText { language: string; value: string }
interface RawSnak { snaktype: string; datavalue?: { type: string; value: unknown }; datatype?: string }
interface RawClaim { mainsnak: RawSnak; rank: 'preferred' | 'normal' | 'deprecated' }
export interface RawEntity {
  id: string
  missing?: string
  redirects?: { from: string; to: string }
  labels?: Record<string, RawText>
  descriptions?: Record<string, RawText>
  aliases?: Record<string, RawText[]>
  claims?: Record<string, RawClaim[]>
}

const texts = (raw?: Record<string, RawText>): Texts =>
  Object.fromEntries(Object.entries(raw ?? {}).map(([k, v]) => [k, v.value]))

export const parseSummary = (raw: RawEntity, id = raw.id): Summary => ({
  id,
  labels: texts(raw.labels),
  descriptions: texts(raw.descriptions),
})

/** Wikidata dates look like "+1952-03-11T00:00:00Z" with a precision (11 = day, 10 = month, 9 = year). */
export function formatTime(time: string, precision: number): string {
  const m = time.match(/^([+-])0*(\d+)-(\d\d)-(\d\d)/)
  if (!m) return time
  const year = (m[1] === '-' ? '-' : '') + m[2].padStart(4, '0')
  if (precision >= 11) return `${year}-${m[3]}-${m[4]}`
  if (precision === 10) return `${year}-${m[3]}`
  return precision === 9 ? year : `~${year}`
}

function parseClaim(property: EntityId, snak: RawSnak): Claim | undefined {
  // External identifiers are numerous and carry little meaning on screen.
  if (snak.snaktype !== 'value' || !snak.datavalue || snak.datatype === 'external-id') return undefined
  const { type, value } = snak.datavalue
  switch (type) {
    case 'wikibase-entityid': {
      const target = (value as { id?: string }).id
      return target && isWikidata(target) ? { property, target } : undefined
    }
    case 'time': {
      const v = value as { time: string; precision: number }
      return { property, value: formatTime(v.time, v.precision) }
    }
    case 'quantity':
      return { property, value: (value as { amount: string }).amount.replace(/^\+/, '') }
    case 'monolingualtext':
      return { property, value: (value as { text: string }).text }
    case 'globecoordinate': {
      const v = value as { latitude: number; longitude: number }
      return { property, value: `${v.latitude.toFixed(4)}, ${v.longitude.toFixed(4)}` }
    }
    case 'string': {
      const text = String(value)
      return { property, value: text, url: /^https?:\/\//.test(text) ? text : undefined }
    }
    default:
      return undefined
  }
}

export function parseEntity(raw: RawEntity, id = raw.id): Entity {
  const claims: Claim[] = []
  for (const [property, list] of Object.entries(raw.claims ?? {})) {
    // Same rule as Wikidata's own "best rank" triples: preferred values win, deprecated never show.
    const preferred = list.filter((c) => c.rank === 'preferred')
    const best = preferred.length ? preferred : list.filter((c) => c.rank === 'normal')
    for (const c of best) {
      const claim = parseClaim(property, c.mainsnak)
      if (claim) claims.push(claim)
    }
  }
  return {
    ...parseSummary(raw, id),
    aliases: Object.fromEntries(Object.entries(raw.aliases ?? {}).map(([k, v]) => [k, v.map((a) => a.value)])),
    claims,
    image: claims.find((c) => c.property === 'P18')?.value,
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Runs at most `max` requests at once. When the server asks to slow down, every request
 * waits for the delay it gave (Retry-After), not only the one that was refused.
 */
export function politeFetch(onPause: (seconds: number) => void = () => {}, max = 2) {
  let active = 0
  let resumeAt = 0
  const waiting: (() => void)[] = []
  return async (url: string, init: RequestInit = {}): Promise<unknown> => {
    if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve))
    else active++
    try {
      for (let attempt = 0; ; attempt++) {
        while (resumeAt > Date.now()) await sleep(resumeAt - Date.now())
        const res = await fetch(url, { ...init, signal: AbortSignal.timeout(45_000) })
        if (res.ok) return await res.json()
        const seconds = Number(res.headers.get('Retry-After')) || 2 ** (attempt + 2)
        if ((res.status === 429 || res.status === 503) && attempt < 2 && seconds <= 120) {
          if (resumeAt < Date.now()) onPause(seconds)
          resumeAt = Math.max(resumeAt, Date.now() + seconds * 1000)
          continue
        }
        throw new HttpError(res.status, `HTTP ${res.status}`)
      }
    } finally {
      // Hand the slot over directly, or free it.
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }
}

/** Links pointing to an entity, each repeated for every known name and description of its source. */
export const linkersQuery = (id: EntityId, limit: number) => `PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX schema: <http://schema.org/>
SELECT ?s ?p ?kind ?text WHERE {
  { SELECT ?s ?p WHERE { ?s ?direct wd:${id} . ?p wikibase:directClaim ?direct . } LIMIT ${limit} }
  OPTIONAL {
    VALUES ?kind { rdfs:label schema:description }
    ?s ?kind ?text .
    FILTER(LANG(?text) IN ("fr", "en", "mul"))
  }
}`

export function parseLinkers(id: EntityId, bindings: Row[]): { rows: Triple[]; summaries: Summary[] } {
  const rows = new Map<string, Triple>()
  const summaries = new Map<EntityId, Summary>()
  for (const r of bindings) {
    const s = r.s && idOf(r.s.value)
    const p = r.p && idOf(r.p.value)
    if (!s || !p || !isWikidata(s) || !isWikidata(p)) continue
    rows.set(`${s} ${p}`, { s, p, o: id })
    if (!r.kind || !r.text) continue
    const summary = summaries.get(s) ?? { id: s, labels: {}, descriptions: {} }
    summary[r.kind.value.endsWith('label') ? 'labels' : 'descriptions'][r.text['xml:lang'] ?? 'mul'] = r.text.value
    summaries.set(s, summary)
  }
  return { rows: [...rows.values()], summaries: [...summaries.values()] }
}

export interface WikidataConfig {
  api: string
  sparql: string
}

export class CachedWikidata implements WikidataSource {
  /** Separate queues: a pause asked by the API must not hold back SPARQL, nor the reverse. */
  private fetchApi: ReturnType<typeof politeFetch>
  private fetchSparql: ReturnType<typeof politeFetch>
  private inFlight = new Map<string, Promise<unknown>>()

  constructor(
    private config: () => WikidataConfig,
    readonly cache: WikidataCache,
    onPause?: (seconds: number) => void,
  ) {
    this.fetchApi = politeFetch(onPause)
    this.fetchSparql = politeFetch(onPause)
  }

  /** Two panels asking for the same thing share one request. */
  private once<T>(key: string, run: () => Promise<T>): Promise<T> {
    const pending = this.inFlight.get(key)
    if (pending) return pending as Promise<T>
    const p = run().finally(() => this.inFlight.delete(key))
    this.inFlight.set(key, p)
    return p
  }

  private api(params: Record<string, string>) {
    const query = new URLSearchParams({ ...params, format: 'json', origin: '*' })
    return this.fetchApi(`${this.config().api}?${query}`)
  }

  private async rawEntities(ids: EntityId[], props: string): Promise<RawEntity[]> {
    const res = (await this.api({ action: 'wbgetentities', ids: ids.join('|'), props, languages: LANGS })) as {
      entities?: Record<string, RawEntity>
    }
    return Object.values(res.entities ?? {}).filter((e) => e.missing === undefined)
  }

  search(text: string, lang: Lang): Promise<Summary[]> {
    const key = `${lang}/${text.trim().toLowerCase()}`
    return this.once(`search/${key}`, async () => {
      let ids = await this.cache.get('searches', key)
      if (!ids) {
        const lists = await Promise.all(
          (['item', 'property'] as const).map(
            (type) =>
              this.api({
                action: 'wbsearchentities', search: text.trim(), type, language: lang, uselang: lang,
                limit: type === 'item' ? '20' : '10',
              }) as Promise<{ search?: { id: string }[] }>,
          ),
        )
        ids = [...new Set(lists.flatMap((l) => (l.search ?? []).map((r) => r.id)))].filter(isWikidata)
        await this.cache.put('searches', key, ids)
      }
      const byId = new Map((await this.summaries(ids)).map((s) => [s.id, s]))
      return ids.flatMap((id) => byId.get(id) ?? [])
    })
  }

  async summaries(ids: EntityId[]): Promise<Summary[]> {
    const unique = [...new Set(ids)].filter(isWikidata)
    const cached = await Promise.all(unique.map((id) => this.cache.get('summaries', id)))
    const missing = unique.filter((_, i) => !cached[i])
    const batches: EntityId[][] = []
    for (let i = 0; i < missing.length; i += 50) batches.push(missing.slice(i, i + 50))
    const fetched = await Promise.all(
      batches.map((batch) =>
        this.once(`summaries/${batch.join()}`, async () => {
          const list = (await this.rawEntities(batch, 'labels|descriptions')).map((raw) =>
            // Merged items answer under their new id; keep the one that was asked for.
            parseSummary(raw, raw.redirects?.from ?? raw.id),
          )
          await Promise.all(list.map((s) => this.cache.put('summaries', s.id, s)))
          return list
        }),
      ),
    )
    return [...cached.filter((s) => s !== undefined), ...fetched.flat()]
  }

  entity(id: EntityId): Promise<Entity | undefined> {
    return this.once(`entity/${id}`, async () => {
      const cached = await this.cache.get('entities', id)
      if (cached) return cached
      const [raw] = await this.rawEntities([id], 'labels|descriptions|aliases|claims')
      if (!raw) return undefined
      const entity = parseEntity(raw, id)
      const { labels, descriptions } = entity
      await Promise.all([
        this.cache.put('entities', id, entity),
        this.cache.put('summaries', id, { id, labels, descriptions }),
      ])
      return entity
    })
  }

  linkers(id: EntityId, limit: 50 | 500): Promise<Triple[]> {
    const key = `${id}/${limit}`
    return this.once(`linkers/${key}`, async () => {
      const cached = await this.cache.get('linkers', key)
      if (cached) return cached
      const res = (await this.fetchSparql(`${this.config().sparql}?${new URLSearchParams({ query: linkersQuery(id, limit) })}`, {
        headers: { Accept: 'application/sparql-results+json' },
      })) as { results: { bindings: Row[] } }
      const { rows, summaries } = parseLinkers(id, res.results.bindings)
      // The names came along: keep them, so that showing the links needs no other request.
      await Promise.all(summaries.map(async (s) => {
        if (!(await this.cache.get('summaries', s.id))) await this.cache.put('summaries', s.id, s)
      }))
      await this.cache.put('linkers', key, rows)
      return rows
    })
  }
}
