import { isWikidata, type EntityId, type Lang } from './model'
import { placePage } from './places'
import type { Row } from './sparql'

/** The same data and nearly the same words: the second one is asked when the first does not answer. */
export const PLACE_SERVICES = [
  { site: 'QLever', url: 'https://qlever.dev/api/osm-planet' },
  { site: 'Sophox', url: 'https://sophox.org/sparql' },
]
const KEYS = ['https://www.openstreetmap.org/wiki/Key:', 'https://wiki.openstreetmap.org/wiki/Key:']

/** Everything OpenStreetMap says of a place, known by its own id or by the one of Wikidata. */
export function detailsQuery(id: EntityId): string | undefined {
  const page = placePage(id)
  const place = page ? `VALUES ?s { <${page}> }`
    : isWikidata(id) ? `{ SELECT DISTINCT ?s WHERE { VALUES ?k { ${KEYS.map((k) => `<${k}wikidata>`).join(' ')} } VALUES ?v { "${id}" <http://www.wikidata.org/entity/${id}> } ?s ?k ?v } LIMIT 5 }`
      : undefined
  return place && `SELECT ?s ?p ?o WHERE { ${place} ?s ?p ?o FILTER(${KEYS.map((k) => `STRSTARTS(STR(?p), "${k}") || `).join('')}?p = <https://www.openstreetmap.org/meta/timestamp>) } LIMIT 2000`
}

export const DETAILS = ['hours', 'phone', 'website', 'email', 'wheelchair', 'operator', 'cuisine', 'access'] as const
export type Detail = (typeof DETAILS)[number]
/** Several names are in use for the same thing: the first one found wins. */
const TAGS: Record<Detail, string[]> = {
  hours: ['opening_hours'], phone: ['phone', 'contact:phone', 'contact:mobile'], website: ['website', 'contact:website', 'url'], email: ['email', 'contact:email'],
  wheelchair: ['wheelchair'], operator: ['operator'], cuisine: ['cuisine'], access: ['fee'],
}
export interface PlaceDetails {
  page: string
  site: string
  rows: { detail: Detail; value: string; url?: string }[]
  /** Day of the last change. */
  changed?: string
}

const DAYS: Record<string, string> = { Mo: 'lun', Tu: 'mar', We: 'mer', Th: 'jeu', Fr: 'ven', Sa: 'sam', Su: 'dim', PH: 'fériés', SH: 'vacances', off: 'fermé', closed: 'fermé' }
const EN_DAYS: Record<string, string> = { Mo: 'Mon', Tu: 'Tue', We: 'Wed', Th: 'Thu', Fr: 'Fri', Sa: 'Sat', Su: 'Sun', PH: 'public holidays', SH: 'school holidays', off: 'closed' }
const MONTHS: Record<string, string> = { Jan: 'janv.', Feb: 'févr.', Mar: 'mars', Apr: 'avr.', May: 'mai', Jun: 'juin', Jul: 'juil.', Aug: 'août', Sep: 'sept.', Oct: 'oct.', Nov: 'nov.', Dec: 'déc.' }
const MONTH = new RegExp(`\\b(${Object.keys(MONTHS).join('|')})\\b(?: (\\d{1,2})\\b(?!:\\d))?`, 'g')
/** Turns the notation of the map, such as "Tu-Su 07:15-18:00; PH off", into words. */
export function readableHours(text: string, lang: Lang): string {
  const fr = lang === 'fr'
  const dated = fr ? text.replace(MONTH, (_, month: string, day?: string) => (day ? `${Number(day)} ` : '') + MONTHS[month]) : text
  return dated.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|SH|off|closed)\b/g, (d) => (fr ? DAYS : EN_DAYS)[d] ?? d).replace(/\s*;\s*/g, '\n').replace(/,(?=\S)/g, ', ')
}

const WORDS: Record<string, [string, string]> = { yes: ['oui', 'yes'], no: ['non', 'no'], limited: ['en partie', 'partly'], designated: ['oui, prévu pour', 'yes, designed for it'] }
function linkOf(detail: Detail, value: string): string | undefined {
  if (detail === 'phone') return `tel:${value.replace(/[^\d+]/g, '')}`
  if (detail === 'email') return /^[^\s@?&]+@[^\s@?&]+$/.test(value) ? `mailto:${value}` : undefined
  if (detail !== 'website') return undefined
  // Anyone can write on the map: only web addresses become links.
  const url = URL.parse(/^[a-z][\w+.-]*:/i.test(value) ? value : `https://${value}`)
  return url && /^https?:$/.test(url.protocol) ? url.href : undefined
}

export function readDetails(rows: Row[], site: string, lang: Lang): PlaceDetails | undefined {
  const places = new Map<string, Map<string, string>>()
  for (const r of rows) {
    const [s, p, o] = [r.s!.value, r.p!.value, r.o!.value]
    const key = KEYS.find((k) => p.startsWith(k))
    const tags = places.get(s) ?? new Map<string, string>()
    places.set(s, tags.set(key ? p.slice(key.length) : 'timestamp', o))
  }
  // A building and its entrance may share a Wikidata entity: keep the best described one.
  const [page, tags] = [...places].filter(([s]) => /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/.test(s)).sort((a, b) => b[1].size - a[1].size)[0] ?? []
  if (!page || !tags) return undefined
  return {
    page, site, changed: tags.get('timestamp')?.slice(0, 10),
    rows: DETAILS.flatMap((detail): PlaceDetails['rows'] => {
      const text = TAGS[detail].map((k) => tags.get(k)).find(Boolean)
      if (!text) return []
      if (detail === 'hours') return [{ detail, value: readableHours(text, lang) }]
      return text.split(';').map((v) => v.trim()).filter(Boolean).slice(0, 3).map((v) => {
        const url = linkOf(detail, v)
        return { detail, value: detail === 'cuisine' ? v.replaceAll('_', ' ') : WORDS[v]?.[lang === 'fr' ? 0 : 1] ?? v, ...(url ? { url } : {}) }
      })
    }),
  }
}

const known = new Map<string, PlaceDetails | null>()
/** Read each time from the map, never copied to the graph: opening hours change. */
export async function placeDetails(id: EntityId, lang: Lang): Promise<PlaceDetails | null> {
  const query = detailsQuery(id)
  if (!query) return null
  const key = `${lang}/${id}`
  const before = known.get(key)
  if (before !== undefined) return before
  let failure: unknown
  for (const { site, url } of PLACE_SERVICES) {
    try {
      const res = await fetch(`${url}?${new URLSearchParams({ query })}`, { headers: { Accept: 'application/sparql-results+json' }, signal: AbortSignal.timeout(10_000) })
      if (!res.ok) throw new Error(`${site} : HTTP ${res.status}`)
      const found = readDetails(((await res.json()) as { results: { bindings: Row[] } }).results.bindings, site, lang) ?? null
      known.set(key, found)
      return found
    } catch (e) {
      failure = e
    }
  }
  throw failure
}
