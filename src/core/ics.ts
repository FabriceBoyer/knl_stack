import { addDays, reminderBase, type Appointment } from './calendar'

const pad = (n: number) => String(n).padStart(2, '0')
const day = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
/** Without a time zone, like the graph: 14:30 stays 14:30 wherever the phone is. */
const local = (d: Date) => `${day(d)}T${pad(d.getHours())}${pad(d.getMinutes())}00`
const escape = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
const FREQUENCY = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }

/** Lines longer than 75 bytes go on in the next one, after a space. */
function fold(line: string): string {
  const encoder = new TextEncoder()
  let size = 0
  return [...line].map((c) => {
    const bytes = encoder.encode(c).length
    if (size + bytes <= 74) {
      size += bytes
      return c
    }
    size = bytes + 1
    return `\r\n ${c}`
  }).join('')
}

export interface EventTexts {
  label: string
  description?: string
  place?: string
}
/** Appointments as a standard calendar file; each reminder becomes an alarm. */
export function toCalendarFile(list: Appointment[], texts: (a: Appointment) => EventTexts, now = new Date()): string {
  const events = list.flatMap((a) => {
    const { label, description, place } = texts(a)
    const base = reminderBase(a).getTime()
    // `until` is excluded: the last possible moment is just before.
    const last = a.until && addDays(a.until, -1)
    return [
      'BEGIN:VEVENT',
      `UID:${a.node}-${local(a.start)}@knl-stack`,
      `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
      a.allDay ? `DTSTART;VALUE=DATE:${day(a.start)}` : `DTSTART:${local(a.start)}`,
      ...(a.allDay ? [`DTEND;VALUE=DATE:${day(a.end)}`] : a.open ? [] : [`DTEND:${local(a.end)}`]),
      ...(a.period ? [`RRULE:FREQ=${FREQUENCY[a.period]}${last ? `;UNTIL=${a.allDay ? day(last) : `${day(last)}T235959`}` : ''}`] : []),
      `SUMMARY:${escape(label)}`,
      ...(description ? [`DESCRIPTION:${escape(description)}`] : []),
      ...(place ? [`LOCATION:${escape(place)}`] : []),
      ...a.reminders.flatMap((minutes) => {
        const offset = Math.round((base - a.start.getTime()) / 60_000) - minutes
        return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(label)}`, `TRIGGER:${offset < 0 ? '-' : ''}PT${Math.abs(offset)}M`, 'END:VALARM']
      }),
      'END:VEVENT',
    ]
  })
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//KNL Stack//Calendar//FR', ...events, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n'
}
export const isUpcoming = (a: Appointment, now = new Date()) => (a.period ? !a.until || a.until > now : a.end > now)
