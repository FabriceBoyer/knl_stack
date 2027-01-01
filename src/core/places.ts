import { isWikidata, type EntityId, type Lang } from './model'
import { politeFetch } from './wikidata'
import type { NodeText } from './stack'

/** A place found outside the graph: a Wikidata entity when it has one, a node to create otherwise. */
export interface Found {
  entity: EntityId
  draft?: NodeText
}
export interface RawPlace {
  osm_type: string
  osm_id: number
  lat: string
  lon: string
  name?: string
  display_name: string
  address?: Record<string, string>
  extratags?: Record<string, string> | null
}

const KINDS: Record<string, string> = { node: 'n', way: 'w', relation: 'r' }
/** The id follows from the one of OpenStreetMap: the same place always gives the same node. */
export const placeId = (type: string, id: number) => `No${KINDS[type]}${id}`
export const placePage = (id: EntityId): string | undefined => {
  const m = id.match(/^No([nwr])(\d+)$/)
  return m ? `https://www.openstreetmap.org/${Object.keys(KINDS).find((k) => KINDS[k] === m[1])}/${m[2]}` : undefined
}

export function readPlace(raw: RawPlace, lang: Lang): Found | undefined {
  if (!KINDS[raw.osm_type] || !Number.isSafeInteger(raw.osm_id)) return undefined
  const same = raw.extratags?.wikidata
  if (same && isWikidata(same)) return { entity: same }
  const [lat, lon] = [Number(raw.lat), Number(raw.lon)]
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined
  const a = raw.address ?? {}
  const city = a.city ?? a.town ?? a.village ?? a.municipality
  const street = [a.house_number, a.road ?? a.pedestrian ?? a.hamlet].filter(Boolean).join(' ')
  const town = [a.postcode, city].filter(Boolean).join(' ')
  const full = [street, town, a.country].filter(Boolean).join(', ') || raw.display_name
  const label = raw.name || [street, city].filter(Boolean).join(', ') || raw.display_name
  return { entity: placeId(raw.osm_type, raw.osm_id), draft: { label, description: full, lang, place: { lat, lon } } }
}

const GAP = 1100
/** Nominatim asks for one search a second at most, never while typing. */
export class OpenStreetMap {
  private fetch = politeFetch(undefined, 1)
  private known = new Map<string, Found[]>()
  private next = 0

  constructor(private url = 'https://nominatim.openstreetmap.org/search') {}

  async search(text: string, lang: Lang): Promise<Found[]> {
    const q = text.trim()
    const key = `${lang}/${q.toLowerCase()}`
    const known = this.known.get(key)
    if (known || !q) return known ?? []
    const wait = this.next - Date.now()
    this.next = Math.max(this.next, Date.now()) + GAP
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    const params = new URLSearchParams({ q, format: 'jsonv2', limit: '10', addressdetails: '1', extratags: '1', 'accept-language': lang })
    const raw = (await this.fetch(`${this.url}?${params}`)) as RawPlace[]
    const found = [...new Map(raw.flatMap((r) => readPlace(r, lang) ?? []).map((f) => [f.entity, f])).values()]
    this.known.set(key, found)
    return found
  }
}
