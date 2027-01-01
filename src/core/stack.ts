import { isProperty, isWikidata, tripleKey, type EntityId, type Lang, type Statement, type Texts, type Triple } from './model'

export interface NodeText {
  label: string
  description: string
  lang: Lang
  /** Texts known in several languages; they replace "label" and "description". */
  labels?: Texts
  descriptions?: Texts
  /** The description is not completed from the links. */
  auto?: false
  /** Machine-readable value of a date, an amount or a position. */
  value?: { type: ValueType; text: string; unit?: EntityId }
  /** The document that the node stands for. */
  file?: StoredFile
  /** Position of a place, in degrees. */
  place?: Position
}
export interface Position {
  lat: number
  lon: number
}
/** A file kept outside the graph, by its path in the documents folder. */
export interface StoredFile {
  path: string
  type: string
}
export type ValueType = 'date' | 'time' | 'dateTime' | 'decimal' | 'point' | 'duration'

/** A place to fill in. Items that share a key are filled together. */
export interface Slot {
  key: string
  name: Texts
  type: 'new' | 'date' | 'time' | 'dateTime' | 'amount' | 'reminder' | 'entity' | 'property'
  /** When left empty, the operation that uses it is skipped. */
  optional?: boolean
  /** Filled with the current date or time when the template is used. */
  auto?: boolean
  /** Accepts several values: the whole sentence is repeated for each. */
  many?: boolean
  /** Also asks for a longer text, kept as the description of the new node. */
  long?: boolean
  /** Initial name of the new node; {date} is replaced. */
  prefill?: Texts
  /** Usual choices, one tap away. */
  options?: EntityId[]
  /** Other possible answers, offered when changing a value filled in advance. */
  suggestions?: EntityId[]
  /** Title of the part of the form it belongs to. */
  group?: Texts
  /** The value filled in advance needs a check. */
  uncertain?: boolean
  /** Fixed id and file of the new node, kept while its name is typed again. */
  node?: EntityId
  file?: StoredFile
}
export type OpName =
  | 'addLink' | 'removeLink' | 'addJustification' | 'addFavorite' | 'removeFavorite' | 'editNode' | 'deleteNode'

export type StackItem =
  /** `draft` is set for a node that will be created when the stack is applied. */
  | { id: string; kind: 'entity'; entity: EntityId; draft?: NodeText; slot?: Slot }
  | { id: string; kind: 'slot'; slot: Slot }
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
  | 'missingOperands' | 'emptySlot' | 'missingOperation' | 'notProperty' | 'notNode'
  | 'linkExists' | 'linkExistsWikidata' | 'linkNotFound' | 'wikidataLink' | 'wikidataNode'
  | 'justificationExists' | 'alreadyFavorite' | 'notFavorite' | 'nodeMissing' | 'conflict'
export interface StackError {
  item: string
  code: ErrorCode
  /** Entities the message talks about. */
  about?: EntityId[]
  count?: number
  slot?: Slot
}

type Value =
  | { type: 'entity'; id: EntityId; item: string; draft: boolean }
  /** `done` links result from an operation: they may be justified, or simply left there. */
  | { type: 'link'; triple: Triple; item: string; done: boolean }
  | { type: 'slot'; slot: Slot; item: string }
  /** Result of an operation skipped because an optional slot is empty. */
  | { type: 'skipped'; item: string }

/**
 * Reads the stack from bottom to top in postfix order: operands first, then the operation.
 *   subject, property, object, addLink            → a link
 *   <link>, source, addJustification              → the same link, so several can follow
 */
export function parseStack(items: StackItem[]): { steps: Step[]; error?: StackError } {
  const steps: Step[] = []
  const values: Value[] = []
  const drafts = new Map(items.flatMap((i) => (i.kind === 'entity' && i.draft ? [[i.entity, { item: i.id, text: i.draft }] as const] : [])))

  /** New nodes are created just before their first use, so that skipped operations create nothing. */
  const emit = (step: Step) => {
    for (const node of entitiesOf(step)) create(node)
    steps.push(step)
  }
  const create = (node: EntityId) => {
    const draft = drafts.get(node)
    if (!draft) return
    drafts.delete(node)
    steps.push({ item: draft.item, type: 'createNode', node, text: draft.text })
  }

  for (const item of items) {
    if (item.kind === 'entity') {
      values.push({ type: 'entity', id: item.entity, item: item.id, draft: !!item.draft })
      continue
    }
    if (item.kind === 'slot') {
      values.push({ type: 'slot', slot: item.slot, item: item.id })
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
    const isResult = (v: Value | undefined) => v?.type === 'link' || v?.type === 'skipped'
    /** Pops subject, property and object, or explains what is wrong. "skip" means: optional and left empty. */
    const popTriple = (extra = 0): Triple | StackError | 'skip' => {
      const available = values.length - 1 - values.findLastIndex(isResult)
      if (available < 3) return { item: item.id, code: 'missingOperands', count: Math.max(3 - available, 1) + extra }
      const three = values.splice(-3) as (Value & { type: 'entity' | 'slot' })[]
      const empty = three.filter((v) => v.type === 'slot')
      if (empty.some((v) => v.slot.optional)) return 'skip'
      if (empty.length) return { item: empty[0].item, code: 'emptySlot', slot: empty[0].slot }
      const [s, p, o] = three.map((v) => (v as Value & { type: 'entity' }).id)
      return isProperty(p) ? { s, p, o } : { item: item.id, code: 'notProperty', about: [p] }
    }
    const done = (triple: Triple) => values.push({ type: 'link', triple, item: item.id, done: true })
    const skip = () => values.push({ type: 'skipped', item: item.id })

    switch (item.op) {
      case 'addLink': {
        const t = popTriple()
        if (t === 'skip') {
          skip()
          break
        }
        if ('code' in t) return { steps, error: t }
        emit({ item: item.id, type: 'addLink', triple: t })
        done(t)
        break
      }
      case 'removeLink': {
        const top = values.at(-1)
        const t = top?.type === 'link' && !top.done ? (values.pop() as typeof top).triple : popTriple()
        if (t === 'skip') break
        if ('code' in t) return { steps, error: t }
        emit({ item: item.id, type: 'removeLink', triple: t })
        break
      }
      case 'addJustification': {
        const source = values.pop()
        if (!source) return fail('missingOperands', undefined, 2)
        if (source.type !== 'entity' && source.type !== 'slot') return fail('missingOperands', undefined, 1)
        const top = values.at(-1)
        // Nothing to justify: the link itself was skipped.
        if (top?.type === 'skipped') break
        const t = top?.type === 'link' ? (values.pop() as typeof top).triple : popTriple()
        if (t === 'skip') {
          skip()
          break
        }
        if ('code' in t) return { steps, error: t }
        if (source.type === 'entity') emit({ item: item.id, type: 'addJustification', triple: t, source: source.id })
        else if (!source.slot.optional) return { steps, error: { item: source.item, code: 'emptySlot', slot: source.slot } }
        done(t)
        break
      }
      default: {
        const v = values.pop()
        if (!v) return fail('missingOperands', undefined, 1)
        if (v.type === 'slot') {
          if (v.slot.optional) break
          return { steps, error: { item: v.item, code: 'emptySlot', slot: v.slot } }
        }
        if (v.type !== 'entity') return fail('notNode')
        if (item.op === 'editNode') emit({ item: item.id, type: 'editNode', node: v.id, text: item.text! })
        else emit({ item: item.id, type: item.op, node: v.id })
      }
    }
  }

  const left = values.filter((v) => (v.type === 'link' ? !v.done : v.type !== 'skipped'))
  // New nodes alone are fine: applying simply creates them.
  if (left.some((v) => v.type !== 'entity' || !v.draft)) {
    return { steps, error: { item: left.at(-1)!.item, code: 'missingOperation', count: left.length } }
  }
  for (const v of left) if (v.type === 'entity') create(v.id)
  return { steps }
}

/** True when the last item is a lone subject, so that a property most likely comes next. */
export function expectsProperty(items: StackItem[]): boolean {
  const start = items.findLastIndex((i) => i.kind === 'op' || i.kind === 'statement') + 1
  return (items.length - start) % 3 === 1
}

/** True when an operation can use what was just added: a whole triple, or a saved link. */
export function expectsOperation(items: StackItem[]): boolean {
  const start = items.findLastIndex((i) => i.kind === 'op' || i.kind === 'statement') + 1
  const added = items.length - start
  if (items[start - 1]?.kind === 'statement') return added <= 1 || added % 3 === 0
  return added > 0 && added % 3 === 0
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
