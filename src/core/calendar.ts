import type { EntityId, Lang } from './model'
import { dateNode, toDateInput } from './special'
import { BUILT_IN } from './templates'

export const APPOINTMENT = 'Q2380882'
export const JOURNAL_ENTRY = 'Njournal'

/** Links read for the calendar and the journal: the same properties as in the templates. */
const START = ['P580', 'P585']
const END = 'P582'
const REPEAT = 'P2257'
const PLACE = 'P276'
const WITH = 'P710'
const ABOUT = 'P921'
export const APPOINTMENT_LINKS = [...START, END, REPEAT, PLACE, WITH]
export const JOURNAL_LINKS = ['P585', PLACE, ABOUT]

/** A link of a dated node; `value` is the typed value of its object, when it has one. */
export interface DatedLink {
  node: EntityId
  property: EntityId
  target: EntityId
  value?: string
  created?: string
}

export type Period = 'day' | 'week' | 'month' | 'year'
const PERIODS: Record<EntityId, Period> = { Q573: 'day', Q23387: 'week', Q5151: 'month', Q577: 'year' }
const PERIOD_DAYS: Record<Period, number> = { day: 1, week: 7, month: 28, year: 365 }

/** `end` is excluded. A whole day runs from midnight to midnight, in local time. */
export interface Occurrence {
  node: EntityId
  start: Date
  end: Date
  allDay: boolean
  /** No end was given: the duration is only there to draw it. */
  open: boolean
  period?: Period
  places: EntityId[]
  people: EntityId[]
}
export interface Appointment extends Occurrence {
  /** Moment from which there are no more occurrences. */
  until?: Date
}

/* ---------- Days, always in local time so that clock changes do not shift anything ---------- */
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
export const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes())
/** Same day of another month, or the last one when that month is shorter. */
export function addMonths(d: Date, n: number): Date {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate()
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last))
}
export const weekStart = (d: Date) => addDays(dayOf(d), -((d.getDay() + 6) % 7))
export const daysFrom = (start: Date, count: number) => Array.from({ length: count }, (_, i) => addDays(start, i))
export const sameDay = (a: Date, b: Date) => toDateInput(a) === toDateInput(b)
/** Whole weeks that contain the month. */
export function monthDays(d: Date): Date[] {
  const first = weekStart(new Date(d.getFullYear(), d.getMonth(), 1))
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 1)
  return daysFrom(first, Math.ceil(Math.round((next.getTime() - first.getTime()) / DAY) / 7) * 7)
}

interface Moment {
  at: Date
  allDay: boolean
}
function parseMoment(value: string | undefined): Moment | undefined {
  if (!value) return undefined
  const allDay = /^-?\d{4,}-\d\d-\d\d$/.test(value)
  const at = new Date(allDay ? `${value}T00:00` : value)
  return Number.isNaN(at.getTime()) ? undefined : { at, allDay }
}

const byNode = (links: DatedLink[]) => {
  const nodes = new Map<EntityId, DatedLink[]>()
  for (const l of links) nodes.set(l.node, [...(nodes.get(l.node) ?? []), l])
  return nodes
}
const targets = (links: DatedLink[], property: EntityId) => [...new Set(links.flatMap((l) => (l.property === property ? [l.target] : [])))]
const moments = (links: DatedLink[], properties: EntityId[]) =>
  [...new Map(links.flatMap((l) => {
    const m = properties.includes(l.property) ? parseMoment(l.value) : undefined
    return m ? [[`${m.allDay}${m.at.getTime()}`, m] as const] : []
  })).values()]

/** One appointment for each start date; a node without a readable one cannot be shown. */
export function readAppointments(links: DatedLink[]): Appointment[] {
  return [...byNode(links)].flatMap(([node, own]) => {
    const ends = moments(own, [END])
    const period = targets(own, REPEAT).map((id) => PERIODS[id]).find(Boolean)
    const more = { node, period, places: targets(own, PLACE), people: targets(own, WITH) }
    return moments(own, START).map(({ at, allDay }): Appointment => {
      const start = allDay ? dayOf(at) : at
      const stop = ends
        .map((e) => (e.allDay || allDay ? addDays(dayOf(e.at), 1) : e.at))
        .filter((e) => e > start)
        .sort((a, b) => a.getTime() - b.getTime())[0] as Date | undefined
      const single = allDay ? addDays(start, 1) : new Date(start.getTime() + 60 * MINUTE)
      // An occurrence cannot last longer than its period: that end is the end of the series.
      const series = stop && period && stop.getTime() - start.getTime() > PERIOD_DAYS[period] * DAY + 60 * MINUTE
      return {
        ...more, start, allDay, end: series ? single : (stop ?? single), open: !allDay && (!stop || !!series),
        until: series ? new Date(stop.getTime() + 1) : undefined,
      }
    })
  })
}

/** Start of the nth repetition; undefined when it does not exist, such as February 30. */
function repeat(start: Date, period: Period, n: number): Date | undefined {
  if (period === 'day') return addDays(start, n)
  if (period === 'week') return addDays(start, 7 * n)
  const months = period === 'month' ? n : 12 * n
  const date = new Date(start.getFullYear(), start.getMonth() + months, start.getDate(), start.getHours(), start.getMinutes())
  return date.getDate() === start.getDate() ? date : undefined
}

/** Everything that touches the period from `from` to `to` (excluded), repetitions included, in order. */
export function occurrences(list: Appointment[], from: Date, to: Date): Occurrence[] {
  const found: Occurrence[] = []
  for (const { until, ...a } of list) {
    const days = Math.round((dayOf(a.end).getTime() - dayOf(a.start).getTime()) / DAY)
    const length = a.end.getTime() - a.start.getTime()
    const add = (start: Date) => {
      const end = a.allDay ? addDays(start, days) : new Date(start.getTime() + length)
      if (start < to && end > from) found.push({ ...a, start, end })
    }
    if (!a.period) {
      add(a.start)
      continue
    }
    const longest = { day: 1, week: 7, month: 31, year: 366 }[a.period]
    // Starts a little early rather than going through every year since the first one.
    let n = Math.max(0, Math.floor((from.getTime() - a.end.getTime()) / DAY / longest) - 1)
    for (; ; n++) {
      const start = repeat(a.start, a.period, n)
      if (!start) continue
      if (start >= to || (until && start >= until)) break
      add(start)
    }
  }
  return found.sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime() || a.node.localeCompare(b.node))
}

export const onDay = (list: Occurrence[], day: Date) => list.filter((o) => o.start < addDays(day, 1) && o.end > day)
/** Whole days and stays of 24 hours or more go above the hours. */
export const isLong = (o: Occurrence) => o.allDay || o.end.getTime() - o.start.getTime() >= DAY

export interface Block {
  occurrence: Occurrence
  /** Minutes since midnight. */
  top: number
  bottom: number
  column: number
  columns: number
}
/** Places the appointments of a day; those at the same time share the width. */
export function layoutDay(list: Occurrence[], day: Date, shortest = 30): Block[] {
  const next = addDays(day, 1)
  const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes()
  const blocks = onDay(list, day).filter((o) => !isLong(o)).map((occurrence): Block => {
    const top = Math.min(occurrence.start < day ? 0 : minutes(occurrence.start), 1440 - shortest)
    const bottom = occurrence.end >= next ? 1440 : minutes(occurrence.end)
    return { occurrence, top, bottom: Math.max(bottom, top + shortest), column: 0, columns: 1 }
  }).sort((a, b) => a.top - b.top || b.bottom - a.bottom)
  let group: Block[] = []
  let columns: number[] = []
  const close = () => group.forEach((b) => (b.columns = columns.length))
  for (const b of blocks) {
    if (columns.every((bottom) => bottom <= b.top)) {
      close()
      group = []
      columns = []
    }
    const free = columns.findIndex((bottom) => bottom <= b.top)
    b.column = free < 0 ? columns.length : free
    columns[b.column] = b.bottom
    group.push(b)
  }
  close()
  return blocks
}

/* ---------- Journal ---------- */
export interface JournalEntry {
  node: EntityId
  /** "2026-12-28" */
  day: string
  /** When it was written, if that was on the day itself. */
  time?: Date
  /** Sort key within the day. */
  order: number
  places: EntityId[]
  subjects: EntityId[]
}
export interface JournalDay {
  day: string
  entries: JournalEntry[]
}
/** Latest day first; within a day, in the order of writing. */
export function readJournal(links: DatedLink[]): JournalDay[] {
  const days = new Map<string, JournalEntry[]>()
  for (const [node, own] of byNode(links)) {
    const created = own[0].created ? new Date(own[0].created) : undefined
    for (const { at, allDay } of moments(own, ['P585'])) {
      const day = toDateInput(at)
      const time = allDay ? (created && toDateInput(created) === day ? created : undefined) : at
      const entry = { node, day, time, places: targets(own, PLACE), subjects: targets(own, ABOUT), order: (time ?? created)?.getTime() ?? 0 }
      days.set(day, [...(days.get(day) ?? []), entry])
    }
  }
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, entries]) => ({
      day,
      entries: entries.sort((a, b) => a.order - b.order || a.node.localeCompare(b.node)),
    }))
}

const prefill = BUILT_IN.find((x) => x.id === 'journal')!.items.flatMap((i) => (i.kind === 'slot' && i.slot.prefill ? [i.slot.prefill] : []))[0]
/** The title proposed by the template only repeats the date: the journal does not show it. */
export const isDefaultTitle = (label: string, day: string) =>
  (['fr', 'en'] as Lang[]).some((lang) => prefill[lang]?.replace('{date}', dateNode(day)?.text.labels?.[lang] ?? '') === label)
