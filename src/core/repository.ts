import { fold, tripleKey, type EntityId, type Statement, type Summary, type Texts, type Triple } from './model'
import { APP_GRAPH, PREFIXES, idOf, iri, literal, propIris, statementIri, type Quad } from './rdf'
import type { DatedLink } from './calendar'
import { FROM_PERSON, OWN_DATES, OWN_TYPES, readPeople, TO_PERSON } from './people'
import { ME, specialNode } from './special'
import { buildTable, type GraphTable, type OwnNode } from './table'
import type { Row, SparqlClient, Term } from './sparql'

export type Dated = Map<EntityId, string>
export interface AppState {
  favorites: Dated
  visited: Dated
  stacked: Dated
  docs: Record<string, string>
  /** Saved templates, as JSON, by id. */
  templates: Record<string, string>
}

export function serializeTerm(t: Term): string {
  if (t.type === 'uri') {
    if (/[<>"{}|^`\\\s]/.test(t.value)) throw new Error(`Invalid IRI: ${t.value}`)
    return `<${t.value}>`
  }
  if (t.type === 'bnode') throw new Error('Blank nodes are not used by this application')
  if (t['xml:lang']) return literal(t.value, t['xml:lang'])
  return literal(t.value, t.datatype ? `<${t.datatype}>` : undefined)
}

function templateIri(id: string) {
  if (!/^[a-z0-9]+$/.test(id)) throw new Error(`Invalid template id: ${id}`)
  return `<urn:knl:template:${id}>`
}

function appliedIri(id: string) {
  if (!/^[a-z0-9]+$/.test(id)) throw new Error(`Invalid stack id: ${id}`)
  return `<urn:knl:applied:${id}>`
}

const VARIANTS: Record<string, string> = {
  a: 'aàáâãäå', c: 'cç', e: 'eèéêë', i: 'iìíîï', n: 'nñ', o: 'oòóôõö', u: 'uùúûü', y: 'yýÿ',
}
/** Regular expression matching a text whatever its case and accents. */
export const looseRegex = (text: string) =>
  [...fold(text)]
    .map((c) => (VARIANTS[c] ? `[${VARIANTS[c]}]` : c.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&').replace('\\-', '-').replace('\\/', '/')))
    .join('')

function quadsFrom(rows: Row[], g?: string): Quad[] {
  return rows.map((r) => ({ s: serializeTerm(r.s!), p: serializeTerm(r.p!), o: serializeTerm(r.o!), g }))
}

/** Reads the personal graph. All writes go through change sets (see plan.ts) except app state. */
export class Repository {
  constructor(readonly client: SparqlClient) {}

  private select(query: string) {
    return this.client.select(PREFIXES + query)
  }

  private async statements(where: string): Promise<Statement[]> {
    const rows = await this.select(`SELECT ?st ?s ?p ?o ?j WHERE {
      ${where}
      ?st knl:subject ?s ; knl:property ?p ; knl:object ?o .
      OPTIONAL { ?st prov:wasDerivedFrom/pr:P248 ?j }
    }`)
    const found = new Map<string, Statement>()
    for (const r of rows) {
      const [id, s, p, o] = [r.st, r.s, r.p, r.o].map((t) => idOf(t!.value))
      if (!id || !s || !p || !o) continue
      const st = found.get(id) ?? { id, s, p, o, justifications: [] }
      const j = r.j && idOf(r.j.value)
      if (j && !st.justifications.includes(j)) st.justifications.push(j)
      found.set(id, st)
    }
    return [...found.values()]
  }

  /** Every personal link that uses the entity as subject, object or property. */
  statementsAbout(id: EntityId): Promise<Statement[]> {
    const x = iri(id)
    return this.statements(
      `{ SELECT DISTINCT ?st WHERE { { ?st knl:subject ${x} } UNION { ?st knl:object ${x} } UNION { ?st knl:property ${x} } } }`,
    )
  }

  /** Every personal link. */
  links(): Promise<Statement[]> {
    return this.statements('')
  }

  /** Every name in the graph, Wikidata entities already used included, but no date nor amount. */
  async labels(): Promise<{ id: EntityId; label: string }[]> {
    const rows = await this.select(`SELECT DISTINCT ?e ?label WHERE { ?e a ?type ; rdfs:label ?label . FILTER NOT EXISTS { ?e rdf:value ?v } }`)
    return rows.flatMap((r) => {
      const id = idOf(r.e!.value)
      return id ? [{ id, label: r.label!.value }] : []
    })
  }

  /** Every personal link that uses one of the entities, at either end or as a justification. */
  statementsUsing(ids: EntityId[]): Promise<Statement[]> {
    if (!ids.length) return Promise.resolve([])
    return this.statements(`{ SELECT DISTINCT ?st WHERE { VALUES ?x { ${ids.map(iri).join(' ')} }
      { ?st knl:subject ?x } UNION { ?st knl:object ?x } UNION { ?st prov:wasDerivedFrom/pr:P248 ?x } } }`)
  }

  /** The nodes among these entities. `plain` ones are dates, times, amounts or delays that the application can write again. */
  async ownNodes(ids: EntityId[]): Promise<Map<EntityId, { plain: boolean }>> {
    if (!ids.length) return new Map()
    const rows = await this.select(`SELECT DISTINCT ?e ?v ?at WHERE { VALUES ?e { ${ids.map(iri).join(' ')} } ?e a knl:Node .
      OPTIONAL { ?e rdf:value ?v } OPTIONAL { GRAPH ${APP_GRAPH} { ?e knl:favoritedAt ?at } } }`)
    return new Map(rows.flatMap((r) => {
      const id = idOf(r.e!.value)
      return id ? [[id, { plain: !!r.v && !r.at && !!specialNode(id) }] as const] : []
    }))
  }

  async statementsMatching(triples: Triple[]): Promise<Map<string, Statement>> {
    if (!triples.length) return new Map()
    const values = triples.map((t) => `(${iri(t.s)} ${iri(t.p)} ${iri(t.o)})`).join(' ')
    const list = await this.statements(`VALUES (?s ?p ?o) { ${values} }`)
    return new Map(list.map((s) => [tripleKey(s), s]))
  }

  /** The given links of every node of a type, with the typed value of what they point to. */
  async dated(type: EntityId, properties: EntityId[]): Promise<DatedLink[]> {
    const direct = new Map(properties.map((p) => [propIris(p).direct.slice(1, -1), p]))
    const rows = await this.select(`SELECT DISTINCT ?n ?p ?o ?v ?created WHERE {
      ?n ${propIris('P31').direct} ${iri(type)} .
      VALUES ?p { ${[...direct.keys()].map((p) => `<${p}>`).join(' ')} }
      ?n ?p ?o .
      OPTIONAL { ?o rdf:value ?v }
      OPTIONAL { ?n schema:dateCreated ?created }
    }`)
    return rows.flatMap((r) => {
      const [node, target, property] = [idOf(r.n!.value), idOf(r.o!.value), direct.get(r.p!.value)]
      return node && target && property ? [{ node, property, target, value: r.v?.value, created: r.created?.value }] : []
    })
  }

  /** Every node linked to a date, whatever the property, with all its links. */
  async daily(): Promise<DatedLink[]> {
    const dated = (node: string) => `${node} rdf:value ?date . FILTER(DATATYPE(?date) IN (xsd:date, xsd:dateTime))`
    const rows = await this.select(`SELECT DISTINCT ?n ?p ?o ?v ?created ?reverse WHERE {
      {
        { SELECT DISTINCT ?n WHERE { ${dated('?day')} ?any knl:object ?day ; knl:subject ?n } }
        ?st knl:subject ?n ; knl:property ?p ; knl:object ?o .
        OPTIONAL { ?o rdf:value ?v }
      } UNION {
        ${dated('?o')} ?st knl:subject ?o ; knl:property ?p ; knl:object ?n .
        BIND(?date AS ?v) BIND(true AS ?reverse)
      }
      OPTIONAL { ?n schema:dateCreated ?created }
    }`)
    return rows.flatMap((r) => {
      const [node, property, target] = [r.n, r.p, r.o].map((x) => idOf(x!.value))
      return node && property && target ? [{ node, property, target, value: r.v?.value, created: r.created?.value, reverse: !!r.reverse }] : []
    })
  }

  /** The whole personal knowledge at once, names included; favorites, histories and stacks are elsewhere. */
  async table(): Promise<GraphTable> {
    const [statements, dates, labels, own, typed] = await Promise.all([
      this.statements(''),
      this.select('SELECT ?st ?at WHERE { ?st a wikibase:Statement ; schema:dateCreated ?at }'),
      this.select('SELECT ?e ?text WHERE { ?e rdfs:label ?text }'),
      this.select(`SELECT ?e ?at ?text WHERE { VALUES ?type { knl:Node knl:Property } ?e a ?type .
        OPTIONAL { ?e schema:dateCreated ?at } OPTIONAL { ?e schema:description ?text } }`),
      this.select('SELECT ?e ?v WHERE { ?e rdf:value ?v }'),
    ])
    const names = new Map<EntityId, Texts>()
    for (const r of labels) {
      const id = idOf(r.e!.value)
      if (id) names.set(id, { ...names.get(id), [r.text!['xml:lang'] ?? 'mul']: r.text!.value })
    }
    const nodes = new Map<EntityId, OwnNode>()
    for (const r of own) {
      const id = idOf(r.e!.value)
      if (!id) continue
      const node = nodes.get(id) ?? { id, added: r.at?.value, descriptions: {} }
      if (r.text) node.descriptions[r.text['xml:lang'] ?? 'mul'] = r.text.value
      nodes.set(id, node)
    }
    const byId = (rows: Row[], key: string, value: string) => new Map(rows.flatMap((r) => {
      const id = idOf(r[key]!.value)
      return id ? [[id, r[value]!.value] as const] : []
    }))
    return buildTable(statements, byId(dates, 'st', 'at'), [...nodes.values()], names, byId(typed, 'e', 'v'))
  }

  /** Me, then everyone the graph mentions as a person. */
  async people(): Promise<EntityId[]> {
    const rows = await this.select(`SELECT DISTINCT ?e ?t WHERE {
      { ?st knl:property ${iri('P31')} ; knl:object ${iri('Q5')} ; knl:subject ?e }
      UNION { VALUES ?p { ${TO_PERSON.map(iri).join(' ')} } ?st knl:property ?p ; knl:object ?e }
      UNION { VALUES ?p { ${FROM_PERSON.map(iri).join(' ')} } ?st knl:property ?p ; knl:subject ?e }
      OPTIONAL { ?x knl:subject ?e ; knl:property ${iri('P31')} ; knl:object ?t }
    }`)
    return readPeople(rows.flatMap((r) => {
      const id = idOf(r.e!.value)
      return id ? [{ id, type: r.t && idOf(r.t.value) }] : []
    }))
  }

  /** The person's links, and all the links of every node that points to them, or is theirs by default. */
  async around(person: EntityId): Promise<DatedLink[]> {
    const x = iri(person)
    const mine = person !== ME ? '' : `
      UNION { VALUES ?type { ${OWN_TYPES.map(iri).join(' ')} } ?a knl:property ${iri('P31')} ; knl:object ?type ; knl:subject ?n }
      UNION { VALUES ?dated { ${OWN_DATES.map(iri).join(' ')} } ?a knl:property ?dated ; knl:subject ?n }`
    const rows = await this.select(`SELECT DISTINCT ?n ?p ?o ?v ?created WHERE {
      { SELECT DISTINCT ?n WHERE { { ?a knl:object ${x} ; knl:subject ?n } UNION { VALUES ?n { ${x} } } ${mine} } }
      ?st knl:subject ?n ; knl:property ?p ; knl:object ?o .
      OPTIONAL { ?o rdf:value ?v }
      OPTIONAL { ?n schema:dateCreated ?created }
    }`)
    return rows.flatMap((r) => {
      const [node, property, target] = [r.n, r.p, r.o].map((t) => idOf(t!.value))
      return node && property && target ? [{ node, property, target, value: r.v?.value, created: r.created?.value }] : []
    })
  }

  /** Links to a single "date and time" node, from the nodes of a type. */
  dateTimeStatements(type: EntityId, properties: EntityId[]): Promise<Statement[]> {
    return this.statements(`VALUES ?p { ${properties.map(iri).join(' ')} }
      ?s ${propIris('P31').direct} ${iri(type)} . ?st knl:subject ?s ; knl:property ?p ; knl:object ?o .
      ?o rdf:value ?v . FILTER(DATATYPE(?v) = xsd:dateTime)`)
  }

  /** Labels stored in the personal graph, for personal nodes and referenced Wikidata entities alike. */
  async summaries(ids: EntityId[], withLinks = false): Promise<Summary[]> {
    if (!ids.length) return []
    const values = [...new Set(ids)].map(iri).join(' ')
    const [rows, links] = await Promise.all([
      this.select(`SELECT ?e ?p ?text WHERE {
        VALUES ?e { ${values} }
        VALUES ?p { rdf:type rdfs:label schema:description knl:autoDescription knl:file schema:encodingFormat geo:asWKT }
        ?e ?p ?text
      }`),
      withLinks ? this.select(`SELECT ?e ?p ?o WHERE { VALUES ?e { ${values} } ?st knl:subject ?e ; knl:property ?p ; knl:object ?o } ORDER BY ?e ?p ?o`) : [],
    ])
    const found = new Map<EntityId, Summary>()
    for (const r of rows) {
      const id = idOf(r.e!.value)!
      const s = found.get(id) ?? { id, labels: {}, descriptions: {} }
      found.set(id, s)
      const kind = r.p!.value
      if (kind.endsWith('label')) s.labels[r.text!['xml:lang'] ?? 'mul'] = r.text!.value
      else if (kind.endsWith('description')) s.descriptions[r.text!['xml:lang'] ?? 'mul'] = r.text!.value
      else if (kind.endsWith('asWKT')) {
        const at = r.text!.value.match(/^POINT\((-?[\d.]+) (-?[\d.]+)\)$/)
        if (at) s.place = { lon: Number(at[1]), lat: Number(at[2]) }
      }
      else if (kind.endsWith(':file')) s.file = { type: '', ...s.file, path: r.text!.value }
      else if (kind.endsWith('encodingFormat')) s.file = { path: '', ...s.file, type: r.text!.value }
      else if (kind.endsWith('autoDescription') && r.text!.value === 'false') s.auto = false
    }
    for (const r of links) {
      const [id, p, o] = [r.e, r.p, r.o].map((x) => idOf(x!.value))
      const s = id && found.get(id)
      if (s && p && o) s.links = [...(s.links ?? []), { p, o }]
    }
    return [...found.values()]
  }

  /** Names of the user's own nodes, latest first, without dates, amounts and documents. */
  async names(limit = 300): Promise<{ label: string; description: string }[]> {
    const rows = await this.select(`SELECT ?e (SAMPLE(?l) AS ?label) (SAMPLE(?d) AS ?description) (MAX(?c) AS ?at) WHERE {
      ?e a knl:Node ; rdfs:label ?l .
      OPTIONAL { ?e schema:description ?d }
      OPTIONAL { ?e schema:dateCreated ?c }
      FILTER NOT EXISTS { ?e rdf:value ?v }
      FILTER NOT EXISTS { ?e knl:file ?f }
    } GROUP BY ?e ORDER BY DESC(?at) LIMIT ${limit}`)
    return rows.flatMap((r) => (r.label ? [{ label: r.label.value, description: r.description?.value ?? '' }] : []))
  }

  async search(text: string): Promise<EntityId[]> {
    const rows = await this.select(`SELECT DISTINCT ?e WHERE {
      ?e a ?type ; rdfs:label ?label .
      FILTER(REGEX(STR(?label), ${literal(looseRegex(text))}, "i"))
    } LIMIT 40`)
    return rows.flatMap((r) => idOf(r.e!.value) ?? [])
  }

  /** Exact triples of a favorite, needed to delete it. */
  async favoriteQuads(id: EntityId): Promise<Quad[]> {
    const rows = await this.select(
      `SELECT ?o WHERE { GRAPH ${APP_GRAPH} { ${iri(id)} knl:favoritedAt ?o } }`,
    )
    return rows.map((r) => ({ s: iri(id), p: 'knl:favoritedAt', o: serializeTerm(r.o!), g: APP_GRAPH }))
  }

  async textQuads(id: EntityId): Promise<Quad[]> {
    const s = iri(id)
    return quadsFrom(
      await this.select(`SELECT ?s ?p ?o WHERE {
        VALUES ?s { ${s} } VALUES ?p { rdfs:label schema:description knl:autoDescription } ?s ?p ?o }`),
    )
  }

  /** Everything that makes up the given links, references included. */
  async statementQuads(list: Statement[]): Promise<Quad[]> {
    if (!list.length) return []
    const values = list.map((s) => statementIri(s.id)).join(' ')
    const rows = await this.select(`SELECT DISTINCT ?s ?p ?o WHERE {
      VALUES ?st { ${values} }
      { ?st ?p ?o BIND(?st AS ?s) }
      UNION { ?s ?p ?st BIND(?st AS ?o) }
      UNION { ?st prov:wasDerivedFrom ?s . ?s ?p ?o }
    }`)
    const direct = list.map((t) => ({ s: iri(t.s), p: propIris(t.p).direct, o: iri(t.o) }))
    return [...quadsFrom(rows), ...direct]
  }

  /** Everything to delete with a node: its texts, its links, and justifications that cite it. */
  async nodeQuads(id: EntityId): Promise<Quad[]> {
    const x = iri(id)
    const [links, own, cited, app] = await Promise.all([
      this.statementsAbout(id).then((l) => this.statementQuads(l)),
      this.select(`SELECT ?s ?p ?o WHERE { VALUES ?s { ${x} } VALUES ?p { rdf:type rdfs:label schema:description schema:dateCreated rdf:value knl:unit knl:autoDescription knl:file schema:encodingFormat geo:asWKT skos:exactMatch } ?s ?p ?o }`),
      this.select(`SELECT DISTINCT ?s ?p ?o WHERE {
        ?ref a wikibase:Reference ; pr:P248 ${x} .
        { ?ref ?p ?o BIND(?ref AS ?s) } UNION { ?s ?p ?ref BIND(?ref AS ?o) }
      }`),
      this.select(`SELECT ?s ?p ?o WHERE { VALUES ?s { ${x} } GRAPH ${APP_GRAPH} { ?s ?p ?o } }`),
    ])
    return [...links, ...quadsFrom(own), ...quadsFrom(cited), ...quadsFrom(app, APP_GRAPH)]
  }

  /* ---------- Application state ---------- */

  async appState(): Promise<AppState> {
    const rows = await this.select(`SELECT ?s ?p ?o WHERE { GRAPH ${APP_GRAPH} { ?s ?p ?o } FILTER(?p NOT IN (knl:appliedAt, knl:appliedStack)) }`)
    const state: AppState = { favorites: new Map(), visited: new Map(), stacked: new Map(), docs: {}, templates: {} }
    const byPredicate: Record<string, Dated> = {
      favoritedAt: state.favorites, lastVisited: state.visited, lastStacked: state.stacked,
    }
    for (const r of rows) {
      const name = r.p!.value.split(':').pop()!
      const id = idOf(r.s!.value)
      if (id && byPredicate[name]) byPredicate[name].set(id, r.o!.value)
      else if (name === 'json' && r.s!.value.startsWith('urn:knl:template:')) {
        state.templates[r.s!.value.slice('urn:knl:template:'.length)] = r.o!.value
      } else if (name === 'json') state.docs[r.s!.value.split(':').pop()!] = r.o!.value
    }
    return state
  }

  /** One record per node and history: the latest date replaces the previous one. */
  async touch(id: EntityId, history: 'lastVisited' | 'lastStacked', at: string): Promise<void> {
    const s = iri(id)
    await this.client.update(`${PREFIXES}
      DELETE { GRAPH ${APP_GRAPH} { ${s} knl:${history} ?old } } INSERT { GRAPH ${APP_GRAPH} { ${s} knl:${history} ${literal(at, 'xsd:dateTime')} } }
      WHERE { OPTIONAL { GRAPH ${APP_GRAPH} { ${s} knl:${history} ?old } } }`)
  }

  async clearHistory(history: 'lastVisited' | 'lastStacked'): Promise<void> {
    await this.client.update(`${PREFIXES} DELETE WHERE { GRAPH ${APP_GRAPH} { ?s knl:${history} ?at } }`)
  }

  async forgetHistory(id: EntityId, which: ('lastVisited' | 'lastStacked')[] = ['lastVisited', 'lastStacked']): Promise<void> {
    await this.client.update(`${PREFIXES} DELETE { GRAPH ${APP_GRAPH} { ?s ?p ?at } } WHERE {
      VALUES ?s { ${iri(id)} } VALUES ?p { ${which.map((w) => `knl:${w}`).join(' ')} } GRAPH ${APP_GRAPH} { ?s ?p ?at } }`)
  }

  saveDoc(name: 'stack' | 'actions', json: string): Promise<void> {
    return this.writeJson(`<urn:knl:state:${name}>`, json)
  }
  saveTemplate(id: string, json: string): Promise<void> {
    return this.writeJson(templateIri(id), json)
  }
  async deleteTemplate(id: string): Promise<void> {
    await this.client.update(`${PREFIXES} DELETE WHERE { GRAPH ${APP_GRAPH} { ${templateIri(id)} knl:json ?json } }`)
  }

  /* Applied stacks are large, so they are read only when their list is on screen. */
  async applied(): Promise<{ id: string; at: string; json: string }[]> {
    const rows = await this.select(`SELECT ?s ?at ?json WHERE { GRAPH ${APP_GRAPH} { ?s knl:appliedAt ?at ; knl:appliedStack ?json } } ORDER BY DESC(?at)`)
    return rows.map((r) => ({ id: r.s!.value.split(':').pop()!, at: r.at!.value, json: r.json!.value }))
  }
  /** Keeps the latest ones only. */
  async saveApplied(id: string, at: string, json: string, keep = 30): Promise<void> {
    const s = appliedIri(id)
    await this.client.update(`${PREFIXES}
      INSERT DATA { GRAPH ${APP_GRAPH} { ${s} knl:appliedAt ${literal(at, 'xsd:dateTime')} ; knl:appliedStack ${literal(json)} } } ;
      DELETE { GRAPH ${APP_GRAPH} { ?s ?p ?o } } WHERE {
        { SELECT ?s WHERE { GRAPH ${APP_GRAPH} { ?s knl:appliedAt ?at } } ORDER BY DESC(?at) OFFSET ${keep} }
        GRAPH ${APP_GRAPH} { ?s ?p ?o }
      }`)
  }
  /** One of them, or all. */
  async forgetApplied(id?: string): Promise<void> {
    await this.client.update(`${PREFIXES} DELETE { GRAPH ${APP_GRAPH} { ?s ?p ?o } } WHERE {
      GRAPH ${APP_GRAPH} { ?s knl:appliedAt ?at ; ?p ?o } ${id === undefined ? '' : `FILTER(?s = ${appliedIri(id)})`} }`)
  }

  private async writeJson(s: string, json: string): Promise<void> {
    await this.client.update(`${PREFIXES}
      DELETE { GRAPH ${APP_GRAPH} { ${s} knl:json ?old } } INSERT { GRAPH ${APP_GRAPH} { ${s} knl:json ${literal(json)} } }
      WHERE { OPTIONAL { GRAPH ${APP_GRAPH} { ${s} knl:json ?old } } }`)
  }
}
