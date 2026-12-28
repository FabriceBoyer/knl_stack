import { isProperty, isWikidata, tripleKey, type EntityId, type Lang, type Statement, type Triple } from './model'

export interface NodeText {
  label: string
  description: string
  lang: Lang
}
export type OpName =
  | 'addLink' | 'removeLink' | 'addJustification' | 'addFavorite' | 'removeFavorite' | 'editNode' | 'deleteNode'

export type StackItem =
  /** `draft` is set for a node that will be created when the stack is applied. */
  | { id: string; kind: 'entity'; entity: EntityId; draft?: NodeText }
  | { id: string; kind: 'statement'; statement: Statement }
  | { id: string; kind: 'op'; op: OpName; text?: NodeText }

export type Step = { item: string } & (
  | { type: 'createNode'; node: EntityId; text: NodeText }
  | { type: 'addLink' | 'removeLink'; triple: Triple }
  | { type: 'addJustification'; triple: Triple; source: EntityId }
  | { type: 'addFavorite' | 'removeFavorite' | 'deleteNode'; node: EntityId }
  | { type: 'editNode'; node: EntityId; text: NodeText }
)

export type ErrorCode =
  | 'missingOperands' | 'missingOperation' | 'notProperty' | 'notNode'
  | 'linkExists' | 'linkExistsWikidata' | 'linkNotFound' | 'wikidataLink' | 'wikidataNode'
  | 'justificationExists' | 'alreadyFavorite' | 'notFavorite' | 'nodeMissing' | 'conflict'
export interface StackError {
  item: string
  code: ErrorCode
  /** Entities the message talks about. */
  about?: EntityId[]
  count?: number
}

type Value =
  | { type: 'entity'; id: EntityId; item: string; draft: boolean }
  /** `done` links result from an operation: they may be justified, or simply left there. */
  | { type: 'link'; triple: Triple; item: string; done: boolean }

const ARITY: Record<OpName, number> = {
  addLink: 3, removeLink: 3, addJustification: 4, addFavorite: 1, removeFavorite: 1, editNode: 1, deleteNode: 1,
}

/**
 * Reads the stack from bottom to top in postfix order: operands first, then the operation.
 *   subject, property, object, addLink            → a link
 *   <link>, source, addJustification              → the same link, so several can follow
 */
export function parseStack(items: StackItem[]): { steps: Step[]; error?: StackError } {
  const steps: Step[] = []
  const values: Value[] = []
  const created = new Set<EntityId>()

  for (const item of items) {
    if (item.kind === 'entity') {
      if (item.draft && !created.has(item.entity)) {
        created.add(item.entity)
        steps.push({ item: item.id, type: 'createNode', node: item.entity, text: item.draft })
      }
      values.push({ type: 'entity', id: item.entity, item: item.id, draft: !!item.draft })
      continue
    }
    if (item.kind === 'statement') {
      const { s, p, o } = item.statement
      values.push({ type: 'link', triple: { s, p, o }, item: item.id, done: false })
      continue
    }

    const fail = (code: ErrorCode, about?: EntityId[], count?: number) => ({
      steps, error: { item: item.id, code, about, count },
    })
    const available = () => {
      const lastLink = values.findLastIndex((v) => v.type === 'link')
      return values.length - 1 - lastLink
    }
    /** Pops subject, property and object, or explains what is wrong. */
    const popTriple = (extra = 0): Triple | StackError => {
      if (available() < 3) {
        return { item: item.id, code: 'missingOperands', count: Math.max(3 - available(), 1) + extra }
      }
      const [s, p, o] = values.splice(-3).map((v) => (v as Value & { type: 'entity' }).id)
      return isProperty(p) ? { s, p, o } : { item: item.id, code: 'notProperty', about: [p] }
    }

    switch (item.op) {
      case 'addLink': {
        const t = popTriple()
        if ('code' in t) return { steps, error: t }
        steps.push({ item: item.id, type: 'addLink', triple: t })
        values.push({ type: 'link', triple: t, item: item.id, done: true })
        break
      }
      case 'removeLink': {
        const top = values.at(-1)
        const t = top?.type === 'link' && !top.done ? (values.pop() as typeof top).triple : popTriple()
        if ('code' in t) return { steps, error: t }
        steps.push({ item: item.id, type: 'removeLink', triple: t })
        break
      }
      case 'addJustification': {
        const source = values.pop()
        if (!source) return fail('missingOperands', undefined, 2)
        if (source.type !== 'entity') return fail('missingOperands', undefined, 1)
        const top = values.at(-1)
        const t = top?.type === 'link' ? (values.pop() as typeof top).triple : popTriple()
        if ('code' in t) return { steps, error: t }
        steps.push({ item: item.id, type: 'addJustification', triple: t, source: source.id })
        values.push({ type: 'link', triple: t, item: item.id, done: true })
        break
      }
      default: {
        const v = values.pop()
        if (!v) return fail('missingOperands', undefined, ARITY[item.op])
        if (v.type !== 'entity') return fail('notNode')
        if (item.op === 'editNode') {
          steps.push({ item: item.id, type: 'editNode', node: v.id, text: item.text! })
        } else steps.push({ item: item.id, type: item.op, node: v.id })
      }
    }
  }

  // New nodes alone are fine: applying simply creates them.
  const left = values.filter((v) => (v.type === 'link' ? !v.done : true))
  if (left.some((v) => v.type === 'link' || !v.draft)) {
    return { steps, error: { item: left.at(-1)!.item, code: 'missingOperation', count: left.length } }
  }
  return { steps }
}

/** True when the last item is a lone subject, so that a property most likely comes next. */
export function expectsProperty(items: StackItem[]): boolean {
  const start = items.findLastIndex((i) => i.kind !== 'entity') + 1
  return (items.length - start) % 3 === 1
}

/** What must be known about both graphs to check the steps. */
export interface Facts {
  statements: Map<string, Statement>
  /** Keys of the checked triples that exist on Wikidata. */
  wikidata: Set<string>
  favorites: Set<EntityId>
  /** Entities present in the personal graph. */
  known: Set<EntityId>
}

export const entitiesOf = (step: Step): EntityId[] => {
  switch (step.type) {
    case 'addLink':
    case 'removeLink':
      return [step.triple.s, step.triple.p, step.triple.o]
    case 'addJustification':
      return [step.triple.s, step.triple.p, step.triple.o, step.source]
    default:
      return [step.node]
  }
}

/** Plays the steps in order against the facts, so that a step sees the effect of the previous ones. */
export function checkSteps(steps: Step[], facts: Facts): StackError | undefined {
  const links = new Map([...facts.statements].map(([k, s]) => [k, new Set(s.justifications)]))
  const alive = new Set(facts.known)
  const favorites = new Set(facts.favorites)
  /** Entities and links already written by this stack. */
  const touched = new Set<string>()

  for (const step of steps) {
    const fail = (code: ErrorCode, about: EntityId[]): StackError => ({ item: step.item, code, about })
    if (step.type === 'createNode') {
      alive.add(step.node)
      touched.add(step.node)
      continue
    }
    const gone = entitiesOf(step).find((id) => !isWikidata(id) && !alive.has(id))
    if (gone) return fail('nodeMissing', [gone])

    switch (step.type) {
      case 'addLink': {
        const key = tripleKey(step.triple)
        const about = entitiesOf(step)
        if (links.has(key)) return fail('linkExists', about)
        if (facts.wikidata.has(key)) return fail('linkExistsWikidata', about)
        links.set(key, new Set())
        for (const x of [key, ...about]) touched.add(x)
        break
      }
      case 'removeLink': {
        const key = tripleKey(step.triple)
        const about = entitiesOf(step)
        if (!links.has(key)) return fail(facts.wikidata.has(key) ? 'wikidataLink' : 'linkNotFound', about)
        if (touched.has(key)) return fail('conflict', about)
        links.delete(key)
        break
      }
      case 'addJustification': {
        const key = tripleKey(step.triple)
        const about = [step.triple.s, step.triple.p, step.triple.o]
        const known = links.get(key)
        if (!known) return fail(facts.wikidata.has(key) ? 'wikidataLink' : 'linkNotFound', about)
        if (known.has(step.source)) return fail('justificationExists', [step.source])
        known.add(step.source)
        for (const x of [key, ...entitiesOf(step)]) touched.add(x)
        break
      }
      case 'addFavorite':
        if (favorites.has(step.node)) return fail('alreadyFavorite', [step.node])
        favorites.add(step.node)
        touched.add(step.node)
        break
      case 'removeFavorite':
        if (!favorites.has(step.node)) return fail('notFavorite', [step.node])
        if (!facts.favorites.has(step.node)) return fail('conflict', [step.node])
        favorites.delete(step.node)
        break
      case 'editNode':
      case 'deleteNode':
        if (isWikidata(step.node)) return fail('wikidataNode', [step.node])
        // Creating or using a node, then rewriting it in the same stack, is ambiguous.
        if (touched.has(step.node)) return fail('conflict', [step.node])
        touched.add(step.node)
        if (step.type === 'deleteNode') {
          alive.delete(step.node)
          favorites.delete(step.node)
          for (const key of links.keys()) if (key.split(' ').includes(step.node)) links.delete(key)
        }
        break
    }
  }
  return undefined
}
