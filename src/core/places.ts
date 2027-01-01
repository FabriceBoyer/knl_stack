import { isWikidata, type EntityId, type Lang } from './model'
import type { Found } from './sources'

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
  const [lat, lon] = [Number(raw.lat), Number(raw.lon)]
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined
  const a = raw.address ?? {}
  const city = a.city ?? a.town ?? a.village ?? a.municipality
  const street = [a.house_number, a.road ?? a.pedestrian ?? a.hamlet].filter(Boolean).join(' ')
  const town = [a.postcode, city].filter(Boolean).join(' ')
  const full = [street, town, a.country].filter(Boolean).join(', ') || raw.display_name
  const label = raw.name || [street, city].filter(Boolean).join(', ') || raw.display_name
  return { entity: placeId(raw.osm_type, raw.osm_id), draft: { label, description: full, lang, place: { lat, lon } }, ...(same && isWikidata(same) ? { same } : {}) }
}

/** Nominatim asks for one search a second at most, never while typing. */
export const OSM_GAP = 1100
