/**
 * Entity ids carry their origin and kind in the first letter:
 *   Q… / P…  Wikidata item / property
 *   N… / R…  personal node / property (relation)
 */
export type EntityId = string
export type Lang = 'fr' | 'en'
export type Texts = Record<string, string>

export interface Summary {
  id: EntityId
  labels: Texts
  descriptions: Texts
  /** Personal nodes only: their own links, from which the rest of the description is deduced. */
  links?: Link[]
  /** Set when the user wants their own words only. */
  auto?: false
  /** Document kept outside the graph. */
  file?: { path: string; type: string }
  /** Position of a place, in degrees. */
  place?: { lat: number; lon: number }
}
export interface Link {
  p: EntityId
  o: EntityId
}

export interface Claim {
  property: EntityId
  target?: EntityId
  /** Human-readable form of a non-entity value. */
  value?: string
  url?: string
}

export interface Entity extends Summary {
  aliases: Record<string, string[]>
  claims: Claim[]
  image?: string
}

export interface Triple {
  s: EntityId
  p: EntityId
  o: EntityId
}

/** A link stored in the personal graph. */
export interface Statement extends Triple {
  id: string
  justifications: EntityId[]
}

/** An incoming or outgoing link, as displayed. `statement` is set for personal links. */
export interface LinkRow extends Triple {
  statement?: Statement
}

export const isProperty = (id: EntityId) => /^[PR]/.test(id)
export const isWikidata = (id: EntityId) => /^[QP]\d+$/.test(id)
/** Page of an entity, item or property, on the Wikidata site. */
export const wikidataPage = (id: EntityId) => `https://www.wikidata.org/wiki/${isProperty(id) ? 'Property:' : ''}${id}`
export const isPersonal = (id: EntityId) => /^[NR][a-z0-9]+$/.test(id)
export const isEntityId = (id: string) => isWikidata(id) || isPersonal(id)

export const tripleKey = (t: Triple) => `${t.s} ${t.p} ${t.o}`

function randomId(length = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('')
}
export const newEntityId = (kind: 'node' | 'property') => (kind === 'property' ? 'R' : 'N') + randomId()
export const newStatementId = () => 's' + randomId(16)
export const newItemId = () => randomId(10)

/** Picks the best text for the interface language, then any available one. */
export function pickText(texts: Texts | undefined, lang: Lang): string | undefined {
  if (!texts) return undefined
  return texts[lang] ?? texts.mul ?? texts.en ?? texts.fr ?? Object.values(texts)[0]
}
export const labelOf = (s: Summary | undefined, id: EntityId, lang: Lang) => pickText(s?.labels, lang) ?? id

/** Case- and accent-insensitive form, for local search. */
export const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
