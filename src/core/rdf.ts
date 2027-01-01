import { isEntityId, isPersonal, type EntityId } from './model'

export const PREFIXES = `
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
PREFIX schema: <http://schema.org/>
PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX pr: <http://www.wikidata.org/prop/reference/>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX knl: <urn:knl:ontology:>
`
const WD = 'http://www.wikidata.org/'
const KNL = 'urn:knl:'

/** Named graph holding favorites, histories and the current stack, apart from the knowledge itself. */
export const APP_GRAPH = '<urn:knl:graph:app>'

function checked(id: EntityId): EntityId {
  if (!isEntityId(id)) throw new Error(`Invalid entity id: ${id}`)
  return id
}
export const iri = (id: EntityId) =>
  isPersonal(checked(id)) ? `<${KNL}entity:${id}>` : `<${WD}entity/${id}>`

/** The three Wikibase forms of a property: direct, statement node, statement value. */
export function propIris(id: EntityId) {
  const base = isPersonal(checked(id)) ? `${KNL}prop:` : `${WD}prop/`
  const sep = isPersonal(id) ? ':' : '/'
  return {
    direct: `<${base}direct${sep}${id}>`,
    claim: `<${base}${isPersonal(id) ? 'claim:' : ''}${id}>`,
    value: `<${base}statement${sep}${id}>`,
  }
}
export function statementIri(id: string) {
  if (!/^s[a-z0-9]+$/.test(id)) throw new Error(`Invalid statement id: ${id}`)
  return `<${KNL}statement:${id}>`
}
export const referenceIri = (statementId: string, source: EntityId) =>
  `<${KNL}reference:${statementIri(statementId).slice(1, -1).split(':').pop()}-${checked(source)}>`

/** Extracts the id from an entity or statement IRI; undefined for foreign IRIs. */
export function idOf(value: string): string | undefined {
  const id = value.match(/^(?:http:\/\/www\.wikidata\.org\/entity\/|urn:knl:(?:entity|statement):)(\w+)$/)?.[1]
  return id
}

const ESCAPES: Record<string, string> = {
  '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f',
}
export function literal(text: string, tag?: string): string {
  // eslint-disable-next-line no-control-regex
  const body = `"${text.replace(/[\\"\n\r\t\x08\f]/g, (c) => ESCAPES[c])}"`
  if (!tag) return body
  return /^[a-z]+(-[a-z0-9]+)*$/i.test(tag) ? `${body}@${tag}` : `${body}^^${tag}`
}
export const dateTime = (d: Date) => literal(d.toISOString(), 'xsd:dateTime')

/** Terms are already serialised, ready to be placed in a SPARQL request. */
export interface Quad {
  s: string
  p: string
  o: string
  /** Default graph when absent. */
  g?: string
}
export interface ChangeSet {
  insert: Quad[]
  remove: Quad[]
}
export const invert = (c: ChangeSet): ChangeSet => ({ insert: c.remove, remove: c.insert })

const block = (quads: Quad[]) =>
  quads
    .map((q) => (q.g ? `GRAPH ${q.g} { ${q.s} ${q.p} ${q.o} . }` : `${q.s} ${q.p} ${q.o} .`))
    .join('\n')

/** One request, which the server runs as a single transaction: all of it or nothing. */
export function toUpdate(c: ChangeSet): string {
  const parts: string[] = []
  if (c.remove.length) parts.push(`DELETE DATA {\n${block(c.remove)}\n}`)
  if (c.insert.length) parts.push(`INSERT DATA {\n${block(c.insert)}\n}`)
  return PREFIXES + parts.join(' ;\n')
}
