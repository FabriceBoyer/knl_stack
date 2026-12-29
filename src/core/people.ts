import { APPOINTMENT, at, byNode, JOURNAL_ENTRY, moments, occurrences, addDays, dayOf, readAppointments, START, START_TIME, targets, times, type DatedLink, type Period } from './calendar'
import { isPersonal, type EntityId } from './model'
import { ME } from './special'

const HUMAN = 'Q5'
/** Links whose object is a person: the same properties as in the templates, then family and authorship. */
export const TO_PERSON = ['P710', 'Rcreditor', 'Rdebtor', 'Rborrower', 'Rlender', 'Rrecommendedby', 'Rpatient', 'Rprescriber', 'P1817', 'P50', 'P170', 'P22', 'P25', 'P26', 'P40', 'P3373']
/** Links only a person has: job, employer, studies, birth, home, family, and where we met. */
export const FROM_PERSON = ['Rmetat', 'P106', 'P108', 'P69', 'P569', 'P19', 'P551', 'P22', 'P25', 'P26', 'P40', 'P3373']
const AUTHOR = ['P50', 'P170']
const DUE = 'Rduedate'
const AMOUNT = 'Ramount'

export type PersonGroup = 'ideas' | 'activities' | 'appointments' | 'tasks' | 'money' | 'wishes' | 'notes' | 'expenses' | 'others'
/** In the order of the page. */
export const PERSON_GROUPS: PersonGroup[] = ['ideas', 'activities', 'appointments', 'tasks', 'money', 'wishes', 'notes', 'expenses', 'others']
const KINDS: Record<EntityId, PersonGroup> = {
  Q131841: 'ideas', [APPOINTMENT]: 'appointments', Q759676: 'tasks', Q3196867: 'money', Nborrowing: 'money', Nwish: 'wishes', [JOURNAL_ENTRY]: 'notes', Q779072: 'expenses',
}

/**
 * Nobody writes "by me" in their own graph: what has one of these types, or a day,
 * belongs to its owner unless it says otherwise.
 */
export const OWN_TYPES = Object.keys(KINDS)
export const OWN_DATES = START

export interface PersonItem {
  node: EntityId
  types: EntityId[]
  /** How it is linked to the person; empty when it is simply theirs. */
  roles: EntityId[]
  amounts: EntityId[]
  day?: Date
  /** The day has a time of its own. */
  timed: boolean
  /** The day is a deadline. */
  due: boolean
  period?: Period
}
export interface PersonFact {
  property: EntityId
  targets: EntityId[]
}
export interface PersonPage {
  /** The person's own links: employer, phone, where we met… */
  facts: PersonFact[]
  groups: { name: PersonGroup; items: PersonItem[] }[]
}

/** People among the candidates: said to be human, or not said to be anything else. */
export function readPeople(candidates: { id: EntityId; type?: EntityId }[]): EntityId[] {
  const types = new Map<EntityId, EntityId[]>()
  for (const { id, type } of candidates) types.set(id, [...(types.get(id) ?? []), ...(type ? [type] : [])])
  return [ME, ...[...types].filter(([id, t]) => id !== ME && (!t.length || t.includes(HUMAN))).map(([id]) => id)]
}

/** Everything known about a person, from the links of the nodes around them. */
export function readPerson(person: EntityId, links: DatedLink[], now = new Date()): PersonPage {
  const nodes = byNode(links)
  const facts = new Map<EntityId, EntityId[]>()
  for (const l of nodes.get(person) ?? []) facts.set(l.property, [...new Set([...(facts.get(l.property) ?? []), l.target])])
  const today = dayOf(now)
  const groups = new Map<PersonGroup, (PersonItem & { order: number })[]>()
  for (const [node, own] of nodes) {
    if (node === person) continue
    const types = targets(own, 'P31')
    const roles = [...new Set(own.flatMap((l) => (l.target === person ? [l.property] : [])))]
    const known = types.map((x) => KINDS[x]).find(Boolean)
    const dated = own.some((l) => OWN_DATES.includes(l.property))
    const group = known ?? (dated && isPersonal(node) && !types.includes(HUMAN) ? 'activities' : 'others')
    if (!roles.length) {
      const by = own.filter((l) => AUTHOR.includes(l.property))
      // Money always names the people involved, so it is never only implied.
      if (person !== ME || by.length || group === 'others' || group === 'money') continue
    }
    const created = own[0].created ? new Date(own[0].created) : undefined
    let when: Pick<PersonItem, 'day' | 'timed' | 'due' | 'period'> = { timed: false, due: false }
    if (group === 'appointments') {
      const list = readAppointments(own)
      const next = occurrences(list, today, addDays(today, 366))[0] ?? list.sort((a, b) => b.start.getTime() - a.start.getTime())[0]
      if (next) when = { day: next.start, timed: !next.allDay, due: false, period: next.period }
    } else {
      const [due] = moments(own, [DUE])
      const [start] = moments(own, START)
      const time = start?.time ?? times(own, START_TIME)[0]
      if (due) when = { day: due.day, timed: false, due: true }
      else if (start) when = { day: time === undefined ? start.day : at(start.day, time), timed: time !== undefined, due: false }
    }
    const item = { node, types, roles, amounts: targets(own, AMOUNT), ...when, order: (when.day ?? created)?.getTime() ?? 0 }
    groups.set(group, [...(groups.get(group) ?? []), item])
  }
  const compare: Partial<Record<PersonGroup, (a: PersonItem & { order: number }, b: PersonItem & { order: number }) => number>> = {
    // What comes next, then the past, latest first.
    appointments: (a, b) => {
      const [x, y] = [a, b].map((i) => i.order >= today.getTime())
      return x !== y ? Number(y) - Number(x) : x ? a.order - b.order : b.order - a.order
    },
    // The most urgent first; no deadline comes last.
    tasks: (a, b) => Number(b.due) - Number(a.due) || (a.due ? a.order - b.order : b.order - a.order),
  }
  return {
    facts: [...facts].filter(([p]) => p !== 'P31').map(([property, list]) => ({ property, targets: list })),
    groups: PERSON_GROUPS.flatMap((name) => {
      const items = groups.get(name)
      return items ? [{ name, items: items.sort((a, b) => (compare[name]?.(a, b) ?? b.order - a.order) || a.node.localeCompare(b.node)) }] : []
    }),
  }
}
