import type { EntityId, Lang } from './model'
import type { NodeText } from './stack'
import type { Row } from './sparql'
import { OSM_GAP, placePage, readPlace, type RawPlace } from './places'
import { politeFetch } from './wikidata'

/** Something found outside the graph: a node to create, and the same thing in Wikidata when it is there. */
export interface Found {
  entity: EntityId
  draft: NodeText
  same?: EntityId
}
export const SOURCES = ['osm', 'companies', 'books', 'food'] as const
export type SourceId = (typeof SOURCES)[number]

interface Source {
  site: string
  /** Where the licence of the data is. */
  home: string
  /** Shortest time between two requests, in ms. */
  gap: number
  /** Wikidata property holding the identifier used by the source. */
  property?: string
  page: (id: EntityId) => string | undefined
  url: (text: string, lang: Lang) => string | undefined
  read: (answer: never, lang: Lang) => (Found | undefined)[]
}

/** Codes are often typed or copied with spaces or dashes. */
const code = (text: string) => {
  const digits = text.replace(/[\s.-]/g, '')
  return /^\d{7,14}$|^\d{9}[xX]$/.test(digits) ? digits : undefined
}
/** What a scanned code asks for. The last digit checks the others: a bad reading is refused. */
export interface Scanned {
  source: SourceId
  text: string
}
export function scanned(text: string): Scanned | undefined {
  if (!/^(\d{8}|\d{12,13})$/.test(text)) return undefined
  const sum = [...text].reverse().reduce((total, d, i) => total + Number(d) * (i % 2 ? 3 : 1), 0)
  if (sum % 10) return undefined
  return { source: /^(978\d{10}|979[1-9]\d{9})$/.test(text) ? 'books' : 'food', text }
}
const sentence = (...parts: (string | number | null | undefined | false)[]) => parts.filter(Boolean).join(', ')
const pageFrom = (pattern: RegExp, page: (key: string) => string) => (id: EntityId) => {
  const key = id.match(pattern)?.[1]
  return key && page(key)
}

export interface RawCompany {
  siren: string
  nom_complet: string | null
  etat_administratif?: string
  siege?: { adresse?: string | null; latitude?: string | null; longitude?: string | null }
}
export function readCompany(raw: RawCompany, lang: Lang): Found | undefined {
  if (!/^\d{9}$/.test(raw.siren) || !raw.nom_complet) return undefined
  const { adresse, latitude, longitude } = raw.siege ?? {}
  const [lat, lon] = [Number(latitude), Number(longitude)]
  const closed = raw.etat_administratif === 'C' && (lang === 'fr' ? 'fermée' : 'closed')
  return {
    entity: `Nc${raw.siren}`,
    draft: {
      label: raw.nom_complet, lang,
      description: sentence(lang === 'fr' ? 'Entreprise' : 'Company', closed, adresse, `SIREN ${raw.siren}`),
      ...(latitude && longitude && Number.isFinite(lat) && Number.isFinite(lon) ? { place: { lat, lon } } : {}),
    },
  }
}

export interface RawBook {
  key: string
  title: string
  author_name?: string[]
  first_publish_year?: number
  editions?: { docs?: { title?: string; language?: string[] }[] }
}
export function readBook(raw: RawBook, lang: Lang): Found | undefined {
  const key = raw.key.match(/^\/works\/OL(\d+)W$/)?.[1]
  if (!key || !raw.title) return undefined
  // The title of a work is often the original one: prefer the one of an edition that the reader knows.
  const edition = raw.editions?.docs?.find((e) => e.language?.includes(lang === 'fr' ? 'fre' : 'eng'))
  return {
    entity: `Nb${key}w`,
    draft: {
      label: edition?.title ?? raw.title, lang,
      description: sentence(lang === 'fr' ? 'Livre' : 'Book', ...[...new Set(raw.author_name)].slice(0, 2), raw.first_publish_year),
    },
  }
}

export interface RawFood {
  code: string
  product_name?: string
  product_name_fr?: string
  product_name_en?: string
  brands?: string | string[]
  quantity?: string
  nutriscore_grade?: string
}
export function readFood(raw: RawFood, lang: Lang): Found | undefined {
  const label = raw[`product_name_${lang}`] || raw.product_name || raw.product_name_fr || raw.product_name_en
  if (!/^\d{7,14}$/.test(raw.code) || !label) return undefined
  const brands = (Array.isArray(raw.brands) ? raw.brands : (raw.brands ?? '').split(','))
    .map((b) => b.replace(/^\w\w:/, '').trim()).filter(Boolean).map((b) => b[0].toUpperCase() + b.slice(1))
  const grade = raw.nutriscore_grade?.match(/^[a-e]$/i)?.[0].toUpperCase()
  return {
    entity: `Ng${raw.code}`,
    draft: {
      label, lang,
      description: sentence(lang === 'fr' ? 'Produit alimentaire' : 'Food product', ...[...new Set(brands)].slice(0, 2), raw.quantity, grade && `Nutri-Score ${grade}`),
    },
  }
}
const FOOD_FIELDS = 'code,product_name,product_name_fr,product_name_en,brands,quantity,nutriscore_grade'

export const sources: Record<SourceId, Source> = {
  osm: {
    site: 'OpenStreetMap', home: 'https://www.openstreetmap.org/copyright', gap: OSM_GAP, page: placePage,
    url: (q, lang) => `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q, format: 'jsonv2', limit: '10', addressdetails: '1', extratags: '1', 'accept-language': lang })}`,
    read: (answer: RawPlace[], lang) => answer.map((r) => readPlace(r, lang)),
  },
  companies: {
    site: 'Annuaire des Entreprises', home: 'https://annuaire-entreprises.data.gouv.fr/', gap: 200, property: 'P1616',
    page: pageFrom(/^Nc(\d{9})$/, (k) => `https://annuaire-entreprises.data.gouv.fr/entreprise/${k}`),
    // Fewer letters are refused by the service.
    url: (q) => (q.length < 3 ? undefined : `https://recherche-entreprises.api.gouv.fr/search?${new URLSearchParams({ q: code(q) ?? q, per_page: '10' })}`),
    read: (answer: { results: RawCompany[] }, lang) => answer.results.map((r) => readCompany(r, lang)),
  },
  books: {
    site: 'Open Library', home: 'https://openlibrary.org/', gap: 1000, property: 'P648',
    page: pageFrom(/^Nb(\d+)w$/, (k) => `https://openlibrary.org/works/OL${k}W`),
    url: (q, lang) => `https://openlibrary.org/search.json?${new URLSearchParams({ q: code(q) ?? q, limit: '10', lang, fields: 'key,title,author_name,first_publish_year,editions,editions.title,editions.language' })}`,
    read: (answer: { docs: RawBook[] }, lang) => answer.docs.map((r) => readBook(r, lang)),
  },
  food: {
    site: 'Open Food Facts', home: 'https://world.openfoodfacts.org/terms-of-use', gap: 1500,
    page: pageFrom(/^Ng(\d{7,14})$/, (k) => `https://world.openfoodfacts.org/product/${k}`),
    url: (q, lang) => (code(q)
      ? `https://world.openfoodfacts.org/api/v2/product/${code(q)}?${new URLSearchParams({ lc: lang, fields: FOOD_FIELDS })}`
      : `https://search.openfoodfacts.org/search?${new URLSearchParams({ q, page_size: '10', langs: lang, fields: FOOD_FIELDS })}`),
    read: (answer: { hits?: RawFood[]; product?: RawFood }, lang) => (answer.hits ?? (answer.product ? [answer.product] : [])).map((r) => readFood(r, lang)),
  },
}
/** The source that a node comes from, and its page there: its id says it all. */
export function origin(id: EntityId): { site: string; page: string } | undefined {
  for (const s of SOURCES) {
    const page = sources[s].page(id)
    if (page) return { site: sources[s].site, page }
  }
  return undefined
}

/** Wikidata entities carrying these identifiers. Two for one identifier say nothing sure: none is kept. */
export async function twins(endpoint: string, property: string, keys: string[]): Promise<Map<string, EntityId>> {
  const query = `SELECT ?e ?v WHERE { VALUES ?v { ${keys.map((k) => `"${k}"`).join(' ')} } ?e <http://www.wikidata.org/prop/direct/${property}> ?v }`
  const res = await fetch(`${endpoint}?${new URLSearchParams({ query })}`, { headers: { Accept: 'application/sparql-results+json' }, signal: AbortSignal.timeout(6000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const rows = ((await res.json()) as { results: { bindings: Row[] } }).results.bindings
  const found = new Map<string, EntityId>()
  const unsure = new Set<string>()
  for (const r of rows) {
    const [key, id] = [r.v!.value, r.e!.value.match(/\/(Q\d+)$/)?.[1]]
    if (!id) continue
    if (found.has(key) && found.get(key) !== id) unsure.add(key)
    found.set(key, id)
  }
  for (const key of unsure) found.delete(key)
  return found
}

/** Public services, asked on request only and never while typing. */
export class OtherSources {
  private known = new Map<string, Found[]>()
  private next = new Map<SourceId, number>()
  private fetch = politeFetch()

  constructor(private endpoint: () => string) {}

  async search(id: SourceId, text: string, lang: Lang): Promise<Found[]> {
    const source = sources[id]
    const q = text.trim()
    const url = q && source.url(q, lang)
    if (!url) return []
    const known = this.known.get(url)
    if (known) return known
    const at = Math.max(this.next.get(id) ?? 0, Date.now())
    this.next.set(id, at + source.gap)
    if (at > Date.now()) await new Promise((resolve) => setTimeout(resolve, at - Date.now()))
    const answer = await this.fetch(url).catch((e) => {
      // An unknown barcode is no failure.
      if (id === 'food' && e.status === 404) return {}
      throw e
    })
    const found = [...new Map(source.read(answer as never, lang).flatMap((f) => (f ? [[f.entity, f]] : []))).values()]
    if (source.property && found.length) {
      const key = (f: Found) => (id === 'books' ? `OL${f.entity.slice(2, -1)}W` : f.entity.slice(2))
      const same = await twins(this.endpoint(), source.property, found.map(key)).catch(() => undefined)
      // Without an answer from Wikidata, the results still serve, but are asked again next time.
      if (!same) return found
      for (const f of found) f.same = same.get(key(f))
    }
    this.known.set(url, found)
    return found
  }
}
