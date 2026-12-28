import { isPersonal, isProperty, isWikidata, newStatementId, tripleKey, type EntityId, type Summary, type Triple } from './model'
import { APP_GRAPH, dateTime, iri, literal, propIris, referenceIri, statementIri, type ChangeSet, type Quad } from './rdf'
import type { Repository } from './repository'
import { checkSteps, entitiesOf, parseStack, type Facts, type NodeText, type StackError, type StackItem, type Step } from './stack'
import type { WikidataSource } from './wikidata'

export interface Check {
  steps: Step[]
  facts: Facts
  error?: StackError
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
    // Wikidata being offline must not prevent editing the personal graph.
    Promise.all(subjects.map((id) => wikidata.entity(id).catch(() => undefined))),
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

/** Finds the first problem in the stack, if any. Reads both graphs but changes nothing. */
export async function checkStack(items: StackItem[], repo: Repository, wikidata: WikidataSource): Promise<Check> {
  const { steps, error } = parseStack(items)
  const facts = await gatherFacts(steps, repo, wikidata)
  // An error lower in the stack comes first: it is the one to fix before the others.
  return { steps, facts, error: checkSteps(steps, facts) ?? error }
}

const textQuads = (s: string, t: NodeText): Quad[] => [
  { s, p: 'rdfs:label', o: literal(t.label, t.lang) },
  ...(t.description ? [{ s, p: 'schema:description', o: literal(t.description, t.lang) }] : []),
]

/** Copies the labels of a Wikidata entity, so that the personal graph is readable on its own. */
const wikidataReference = (id: EntityId, summary?: Summary): Quad[] => [
  { s: iri(id), p: 'rdf:type', o: 'knl:WikidataReference' },
  ...Object.entries(summary?.labels ?? {}).map(([lang, v]) => ({ s: iri(id), p: 'rdfs:label', o: literal(v, lang) })),
  ...Object.entries(summary?.descriptions ?? {}).map(([lang, v]) => ({
    s: iri(id), p: 'schema:description', o: literal(v, lang),
  })),
]

const dedupe = (quads: Quad[]) => [...new Map(quads.map((q) => [`${q.g} ${q.s} ${q.p} ${q.o}`, q])).values()]

/** Turns checked steps into exact triples to add and remove. The result can be inverted to undo it. */
export async function buildChanges(
  { steps, facts }: Check,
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

  if (referenced.size) {
    const list = await wikidata.summaries([...referenced]).catch(() => [] as Summary[])
    const byId = new Map(list.map((s) => [s.id, s]))
    for (const id of referenced) insert.push(...wikidataReference(id, byId.get(id)))
  }
  return { insert: dedupe(insert), remove: dedupe(remove) }
}
