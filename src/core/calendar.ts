import { newItemId, type EntityId, type Lang, type Statement } from './model'
import { dateNode, durationMinutes, timeNode, toDateInput, type SpecialNode } from './special'
import type { StackItem } from './stack'
import { BUILT_IN, VOCABULARY } from './templates'

export const APPOINTMENT = 'Q2380882'
export const JOURNAL_ENTRY = 'Njournal'

/** Links read for the calendar and the journal: the same properties as in the templates. */
export const START = ['P580', 'P585']
const END = 'P582'
export const START_TIME = 'Rstarttime'
const END_TIME = 'Rendtime'
const REMINDER = 'Rreminder'
const TYPE = 'P31'
const REPEAT = 'P2257'
const PLACE = 'P276'
const WITH = 'P710'
const ABOUT = 'P921'
export const APPOINTMENT_LINKS = [...START, END, START_TIME, END_TIME, REPEAT, PLACE, WITH, REMINDER]
export const DATE_LINKS = [...START, END]

/** A link of a dated node; `value` is the typed value of its object, when it has one. */
export interface DatedLink {
  node: EntityId
  property: EntityId
  target: EntityId
  value?: string
  created?: string
  /** The date is the subject of the link, and the node its object. */
  reverse?: boolean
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
  /** Minutes before the start, longest first. */
  reminders: number[]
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
  day: Date
  /** Minutes since midnight; absent for a whole day. */
  time?: number
}
export const at = (day: Date, minutes: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes)
/** A date, or a date and time as appointments used to have. */
function parseMoment(value: string | undefined): Moment | undefined {
  const m = value?.match(/^\d{4}-\d\d-\d\d(T.+)?$/)
  if (!m) return undefined
  const date = new Date(m[1] ? value! : `${value}T00:00`)
  if (Number.isNaN(date.getTime())) return undefined
  return { day: dayOf(date), time: m[1] ? date.getHours() * 60 + date.getMinutes() : undefined }
}
function parseTime(value: string | undefined): number | undefined {
  const m = value?.match(/^(\d\d):(\d\d)/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined
}

export const byNode = (links: DatedLink[]) => {
  const nodes = new Map<EntityId, DatedLink[]>()
  for (const l of links) nodes.set(l.node, [...(nodes.get(l.node) ?? []), l])
  return nodes
}
export const targets = (links: DatedLink[], property: EntityId) => [...new Set(links.flatMap((l) => (l.property === property ? [l.target] : [])))]
export const moments = (links: DatedLink[], properties: EntityId[]) =>
  [...new Map(links.flatMap((l) => {
    const m = properties.includes(l.property) ? parseMoment(l.value) : undefined
    return m ? [[`${m.day.getTime()} ${m.time}`, m] as const] : []
  })).values()]
export const times = (links: DatedLink[], property: EntityId) =>
  [...new Set(links.flatMap((l) => (l.property === property ? (parseTime(l.value) ?? []) : [])))].sort((a, b) => a - b)

/** One appointment for each start; a node without a readable day cannot be shown. */
export function readAppointments(links: DatedLink[]): Appointment[] {
  return [...byNode(links)].flatMap(([node, own]) => {
    const ends = moments(own, [END])
    const endTime = times(own, END_TIME)[0] as number | undefined
    const period = targets(own, REPEAT).map((id) => PERIODS[id]).find(Boolean)
    const more = { node, period, places: targets(own, PLACE), people: targets(own, WITH),
      reminders: [...new Set(own.flatMap((l) => (l.property === REMINDER ? (durationMinutes(l.value) ?? []) : [])))].sort((a, b) => b - a),
    }
    const startTimes: (number | undefined)[] = times(own, START_TIME)
    const starts = moments(own, START).flatMap((m) =>
      m.time !== undefined || !startTimes.length ? [m] : startTimes.map((time) => ({ ...m, time })))
    return starts.map(({ day, time }): Appointment => {
      const allDay = time === undefined
      const start = at(day, time ?? 0)
      /** End at that hour, the next day when it is earlier than the start. */
      const until = (end: number | undefined) =>
        end === undefined || time === undefined || end === time ? undefined : at(end < time ? addDays(day, 1) : day, end)
      const last = ends
        .map((e) => {
          const end = e.time ?? endTime
          return { ...e, end, stop: allDay || end === undefined ? addDays(e.day, 1) : at(e.day, end) }
        })
        .filter((e) => e.stop > start)
        .sort((a, b) => a.stop.getTime() - b.stop.getTime())[0] as (Moment & { end?: number; stop: Date }) | undefined
      const days = last ? Math.round((last.day.getTime() - day.getTime()) / DAY) : 0
      // An occurrence cannot last longer than its period: such a last day ends the series instead.
      const night = days === 1 && !!last && last.stop.getTime() - start.getTime() < DAY
      const series = !!last && !!period && days >= PERIOD_DAYS[period] && !night
      const stop = series ? until(last.end) : last ? last.stop : ends.length ? undefined : until(endTime)
      return {
        ...more, start, allDay, open: !allDay && !stop,
        end: stop ?? (allDay ? addDays(start, 1) : new Date(start.getTime() + 60 * MINUTE)),
        until: series ? addDays(last.day, 1) : undefined,
      }
    })
  })
}

/**
 * Appointments used to have a single "date and time" node, which kept them apart from their day.
 * This stack replaces it with a day and a time; justifications follow the day.
 */
export function splitDates(statements: Statement[]): StackItem[] {
  const op = (name: 'addLink' | 'removeLink' | 'addJustification'): StackItem => ({ id: newItemId(), kind: 'op', op: name })
  const entity = (id: EntityId, draft = VOCABULARY[id]): StackItem => ({ id: newItemId(), kind: 'entity', entity: id, draft })
  const special = (n: SpecialNode) => entity(n.id, n.text)
  return statements.flatMap((statement) => {
    const m = statement.o.match(/^Nt(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)$/)
    const day = m && dateNode(`${m[1]}-${m[2]}-${m[3]}`)
    const time = m && timeNode(`${m[4]}:${m[5]}`)
    if (!day || !time) return []
    const { s, p } = statement
    return [
      { id: newItemId(), kind: 'statement', statement } as StackItem, op('removeLink'),
      entity(s), entity(p), special(day), op('addLink'),
      ...statement.justifications.flatMap((j) => [entity(j), op('addJustification')]),
      entity(s), entity(p === END ? END_TIME : START_TIME), special(time), op('addLink'),
    ]
  })
}
export const isOldDate = (l: DatedLink) => DATE_LINKS.includes(l.property) && /^Nt\d{12}$/.test(l.target)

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

/** A whole day has no hour to count from: its reminders count from nine in the morning. */
export const reminderBase = (o: Occurrence) => (o.allDay ? at(o.start, 9 * 60) : o.start)
/** Reminders to give after `from` and until `to`; an occurrence is only announced once in between. */
export function dueReminders(list: Appointment[], from: Date, to: Date): Occurrence[] {
  const reminded = list.filter((a) => a.reminders.length)
  const longest = Math.max(0, ...reminded.flatMap((a) => a.reminders))
  return occurrences(reminded, addDays(from, -1), addDays(new Date(to.getTime() + longest * MINUTE), 1)).filter((o) =>
    o.reminders.some((minutes) => {
      const time = reminderBase(o).getTime() - minutes * MINUTE
      return time > from.getTime() && time <= to.getTime()
    }))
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
export interface DayItem {
  node: EntityId
  /** What it is, from its "instance of" links. */
  types: EntityId[]
  /** How it is linked to the day, when that says more than "date". */
  roles: EntityId[]
  /** Its own time, or when it was written if that was on the day itself. */
  time?: Date
  places: EntityId[]
  subjects: EntityId[]
}
export interface JournalDay {
  /** "2026-12-28" */
  day: string
  appointments: Occurrence[]
  entries: DayItem[]
  others: DayItem[]
}
/** Everything linked to a day, latest day first; within a day, in order of time. */
export function readJournal(links: DatedLink[], now = new Date()): JournalDay[] {
  const today = toDateInput(now)
  const days = new Map<string, (DayItem & { order: number })[]>([[today, []]])
  const appointments = [...byNode(links)].filter(([, own]) => targets(own, TYPE).includes(APPOINTMENT))
  const scheduled = readAppointments(appointments.flatMap(([, own]) => own.filter((l) => !l.reverse)))
  const isAppointment = new Set(scheduled.map((a) => a.node))
  for (const [node, own] of byNode(links)) {
    const created = own[0].created ? new Date(own[0].created) : undefined
    const startTime = times(own, START_TIME)[0] as number | undefined
    const mine = new Map<string, DayItem & { order: number }>()
    for (const l of own) {
      const m = parseMoment(l.value)
      if (!m) continue
      const day = toDateInput(m.day)
      if (!days.has(day)) days.set(day, [])
      // Its appointment is shown instead.
      if (isAppointment.has(node) && DATE_LINKS.includes(l.property) && !l.reverse) continue
      const minutes = m.time ?? (l.property === END ? undefined : startTime)
      const time = minutes !== undefined ? at(m.day, minutes) : created && toDateInput(created) === day ? created : undefined
      const item = mine.get(day) ?? {
        node, types: targets(own, TYPE), roles: [], time, places: targets(own, PLACE), subjects: targets(own, ABOUT), order: (time ?? created)?.getTime() ?? 0,
      }
      if (!START.includes(l.property) && !item.roles.includes(l.property)) item.roles.push(l.property)
      mine.set(day, item)
    }
    for (const [day, item] of mine) days.get(day)!.push(item)
  }
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, items]) => {
      const start = new Date(`${day}T00:00`)
      const sorted = items.sort((a, b) => a.order - b.order || a.node.localeCompare(b.node))
      const isEntry = (i: DayItem) => i.types.includes(JOURNAL_ENTRY)
      return {
        day, appointments: onDay(occurrences(scheduled, start, addDays(start, 1)), start),
        entries: sorted.filter(isEntry), others: sorted.filter((i) => !isEntry(i)),
      }
    })
    .filter((d) => d.appointments.length + d.entries.length + d.others.length)
}

const prefill = BUILT_IN.find((x) => x.id === 'journal')!.items.flatMap((i) => (i.kind === 'slot' && i.slot.prefill ? [i.slot.prefill] : []))[0]
/** The title proposed by the template only repeats the date: the journal does not show it. */
export const isDefaultTitle = (label: string, day: string) =>
  (['fr', 'en'] as Lang[]).some((lang) => prefill[lang]?.replace('{date}', dateNode(day)?.text.labels?.[lang] ?? '') === label)
