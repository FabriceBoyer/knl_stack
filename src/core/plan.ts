import { isPersonal, isProperty, isWikidata, newStatementId, tripleKey, type EntityId, type Statement, type Summary, type Texts, type Triple } from './model'
import { APP_GRAPH, dateTime, iri, literal, propIris, referenceIri, statementIri, type ChangeSet, type Quad } from './rdf'
import type { Repository } from './repository'
import { origin } from './sources'
import { ME, specialNode } from './special'
import { checkSteps, entitiesOf, parseStack, type Facts, type NodeText, type StackError, type StackItem, type Step, type ValueType } from './stack'
import { VOCABULARY } from './templates'
import type { WikidataSource } from './wikidata'

export interface Check {
  steps: Step[]
  facts: Facts
  error?: StackError
  /** Nodes that the deletions leave without any link: the user decides. */
  isolated: EntityId[]
  /** Dates, times and amounts left without any link, deleted along. */
  cleared: EntityId[]
}

/** Wikidata may be slow, paused or offline: personal data must never wait for it for long. */
const PATIENCE = 4_000
const patiently = <T>(work: Promise<T>): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), PATIENCE)
  })
  return Promise.race([work.catch(() => undefined), limit]).finally(() => clearTimeout(timer))
}

async function gatherFacts(steps: Step[], repo: Repository, wikidata: WikidataSource): Promise<Facts> {
  const triples: Triple[] = steps.flatMap((s) => ('triple' in s ? [s.triple] : []))
  const ids = [...new Set(steps.flatMap(entitiesOf))]
  const subjects = [
    ...new Set(triples.filter((t) => [t.s, t.p, t.o].every(isWikidata)).map((t) => t.s)),
  ]
  const [statements, known, app, entities] = await Promise.all([
    repo.statementsMatching(triples),
    repo.summaries(ids),
    steps.some((s) => s.type.endsWith('Favorite')) ? repo.appState() : undefined,
    Promise.all(subjects.map((id) => patiently(wikidata.entity(id)))),
  ])
  const onWikidata = new Set(
    entities.flatMap((e) => e?.claims.flatMap((c) => (c.target ? [tripleKey({ s: e.id, p: c.property, o: c.target })] : [])) ?? []),
  )
  return {
    statements,
    wikidata: onWikidata,
    favorites: new Set(app?.favorites.keys()),
    known: new Set(known.map((s) => s.id)),
  }
}

/** Nodes linked today to what the stack deletes, and to nothing once it is applied. */
async function leftAlone(steps: Step[], repo: Repository): Promise<Pick<Check, 'isolated' | 'cleared'>> {
  const deleted = new Set(steps.flatMap((s) => (s.type === 'deleteNode' ? [s.node] : [])))
  const unlinked = new Set(steps.flatMap((s) => (s.type === 'removeLink' ? [tripleKey(s.triple)] : [])))
  const gone = (s: Statement) => unlinked.has(tripleKey(s)) || [s.s, s.p, s.o].some((id) => deleted.has(id))
  const ends = (s: Statement) => [s.s, s.o, ...s.justifications]
  // What the stack uses elsewhere is wanted.
  const kept = new Set([ME, ...deleted, ...steps.filter((s) => s.type !== 'removeLink').flatMap(entitiesOf)])
  const lost = (await Promise.all([...deleted].map((id) => repo.statementsAbout(id)))).flat()
  const near = [...new Set(lost.flatMap(ends))].filter((id) => isPersonal(id) && !isProperty(id) && !kept.has(id) && !(id in VOCABULARY))
  const [remaining, nodes] = await Promise.all([repo.statementsUsing(near), repo.ownNodes(near)])
  const used = new Set(remaining.filter((s) => !gone(s)).flatMap(ends))
  const alone = near.filter((id) => nodes.has(id) && !used.has(id))
  return { isolated: alone.filter((id) => !nodes.get(id)!.plain), cleared: alone.filter((id) => nodes.get(id)!.plain) }
}

/** Finds the first problem in the stack, if any. Reads both graphs but changes nothing. */
export async function checkStack(items: StackItem[], repo: Repository, wikidata: WikidataSource): Promise<Check> {
  let { steps: parsed, error } = parseStack(items)
  const facts = await gatherFacts(parsed, repo, wikidata)
  // A date or an amount may have been cleaned up since it was put in the stack or in a template.
  const again = new Map(parsed.flatMap(entitiesOf).flatMap((id) => {
    const node = isPersonal(id) && !facts.known.has(id) ? specialNode(id) : undefined
    return node ? [[id, node.text] as const] : []
  }))
  if (again.size) ({ steps: parsed, error } = parseStack(items.map((i) => (i.kind === 'entity' && !i.draft && again.has(i.entity) ? { ...i, draft: again.get(i.entity) } : i))))
  // "Me" or a date may exist already: it is then used as it is, not created again.
  const steps = parsed.filter((s) => s.type !== 'createNode' || !facts.known.has(s.node))
  // An error lower in the stack comes first: it is the one to fix before the others.
  const problem = checkSteps(steps, facts) ?? error
  return { steps, facts, error: problem, ...(problem ? { isolated: [], cleared: [] } : await leftAlone(steps, repo)) }
}

const texts = (s: string, p: string, list: Texts): Quad[] =>
  Object.entries(list).filter(([, v]) => v.trim()).map(([lang, v]) => ({ s, p, o: literal(v.trim(), lang) }))
const textQuads = (s: string, t: NodeText): Quad[] => [
  ...texts(s, 'rdfs:label', t.labels ?? { [t.lang]: t.label }),
  ...texts(s, 'schema:description', t.descriptions ?? { [t.lang]: t.description }),
  ...(t.auto === false ? [{ s, p: 'knl:autoDescription', o: literal('false', 'xsd:boolean') }] : []),
]

const fileQuads = (s: string, file: NodeText['file']): Quad[] => (file ? [
  { s, p: 'knl:file', o: literal(file.path) }, { s, p: 'schema:encodingFormat', o: literal(file.type) },
] : [])

/** Where the thing is, and its page in the source it was found in. */
const originQuads = (s: string, node: EntityId, place: NodeText['place']): Quad[] => {
  const page = origin(node)?.page
  return [
    ...(place ? [{ s, p: 'geo:asWKT', o: literal(`POINT(${place.lon} ${place.lat})`, 'geo:wktLiteral') }] : []),
    ...(page ? [{ s, p: 'skos:exactMatch', o: `<${page}>` }] : []),
  ]
}

const DATATYPES: Record<ValueType, string> = {
  date: 'xsd:date', time: 'xsd:time', dateTime: 'xsd:dateTime', decimal: 'xsd:decimal', point: 'geo:wktLiteral', duration: 'xsd:dayTimeDuration',
}
function valueQuads(s: string, value: NodeText['value']): Quad[] {
  if (!value) return []
  const datatype = DATATYPES[value.type]
  if (!datatype) throw new Error(`Unknown value type: ${value.type}`)
  return [
    { s, p: 'rdf:value', o: literal(value.text, datatype) },
    ...(value.unit ? [{ s, p: 'knl:unit', o: iri(value.unit) }] : []),
  ]
}

/** Copies the labels of a Wikidata entity, so that the personal graph is readable on its own. */
const wikidataReference = (id: EntityId, summary: Summary): Quad[] => [
  { s: iri(id), p: 'rdf:type', o: 'knl:WikidataReference' },
  ...Object.entries(summary.labels).map(([lang, v]) => ({ s: iri(id), p: 'rdfs:label', o: literal(v, lang) })),
  ...Object.entries(summary.descriptions).map(([lang, v]) => ({
    s: iri(id), p: 'schema:description', o: literal(v, lang),
  })),
]

const dedupe = (quads: Quad[]) => [...new Map(quads.map((q) => [`${q.g} ${q.s} ${q.p} ${q.o}`, q])).values()]

/** Turns checked steps into exact triples to add and remove. The result can be inverted to undo it. */
export async function buildChanges(
  { steps, facts, cleared }: Check,
  repo: Repository,
  wikidata: WikidataSource,
  now = new Date(),
): Promise<ChangeSet> {
  const insert: Quad[] = []
  const remove: Quad[] = []
  const at = dateTime(now)
  const statementIds = new Map([...facts.statements].map(([k, s]) => [k, s.id]))
  const referenced = new Set<EntityId>()

  for (const step of steps) {
    switch (step.type) {
      case 'createNode': {
        const s = iri(step.node)
        insert.push(
          { s, p: 'rdf:type', o: isProperty(step.node) ? 'knl:Property' : 'knl:Node' },
          ...textQuads(s, step.text),
          ...valueQuads(s, step.text.value),
          ...fileQuads(s, step.text.file),
          ...originQuads(s, step.node, step.text.place),
          { s, p: 'schema:dateCreated', o: at },
        )
        break
      }
      case 'addLink': {
        const [s, p, o] = entitiesOf(step).map(iri)
        const forms = propIris(step.triple.p)
        const id = newStatementId()
        const st = statementIri(id)
        statementIds.set(tripleKey(step.triple), id)
        insert.push(
          { s, p: forms.direct, o },
          { s, p: forms.claim, o: st },
          { s: st, p: 'rdf:type', o: 'wikibase:Statement' },
          { s: st, p: forms.value, o },
          { s: st, p: 'knl:subject', o: s },
          { s: st, p: 'knl:property', o: p },
          { s: st, p: 'knl:object', o },
          { s: st, p: 'schema:dateCreated', o: at },
        )
        break
      }
      case 'removeLink':
        remove.push(...(await repo.statementQuads([facts.statements.get(tripleKey(step.triple))!])))
        break
      case 'addJustification': {
        const id = statementIds.get(tripleKey(step.triple))!
        const ref = referenceIri(id, step.source)
        insert.push(
          { s: statementIri(id), p: 'prov:wasDerivedFrom', o: ref },
          { s: ref, p: 'rdf:type', o: 'wikibase:Reference' },
          { s: ref, p: 'pr:P248', o: iri(step.source) },
          { s: ref, p: 'schema:dateCreated', o: at },
        )
        break
      }
      case 'addFavorite':
        insert.push({ s: iri(step.node), p: 'knl:favoritedAt', o: at, g: APP_GRAPH })
        break
      case 'removeFavorite':
        remove.push(...(await repo.favoriteQuads(step.node)))
        break
      case 'editNode':
        remove.push(...(await repo.textQuads(step.node)))
        insert.push(...textQuads(iri(step.node), step.text))
        break
      case 'deleteNode':
        remove.push(...(await repo.nodeQuads(step.node)))
        break
    }
    if (['addLink', 'addJustification', 'addFavorite'].includes(step.type)) {
      for (const id of entitiesOf(step)) if (!isPersonal(id) && !facts.known.has(id)) referenced.add(id)
    }
  }

  for (const quads of await Promise.all(cleared.map((id) => repo.nodeQuads(id)))) remove.push(...quads)

  if (referenced.size) {
    // An entity left without its copy stays unknown, so its next use tries again.
    for (const s of (await patiently(wikidata.summaries([...referenced]))) ?? []) insert.push(...wikidataReference(s.id, s))
  }
  return { insert: dedupe(insert), remove: dedupe(remove) }
}
