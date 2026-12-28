import { CalendarPlus, ChevronLeft, ChevronRight, Repeat } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  addDays, addMonths, APPOINTMENT, APPOINTMENT_LINKS, dayOf, daysFrom, isLong, layoutDay, monthDays, occurrences, onDay, readAppointments, sameDay, weekStart,
  type Block, type Occurrence,
} from '../core/calendar'
import { BUILT_IN } from '../core/templates'
import { applyTemplate, repository, select, updateSettings, useStore } from '../state/store'
import { useLabels, useLang, useT, useTexts, usePersonal } from './hooks'
import { Segments } from './SearchPanel'

const HOUR = 48
const AGENDA_DAYS = 90
const locale = (lang: string) => (lang === 'fr' ? 'fr-FR' : 'en-GB')
const appointment = BUILT_IN.find((x) => x.id === 'rdvfull')!
const create = (at: Date) => void applyTemplate(appointment, at)

/** Current time, so that the "now" line and today follow the clock. */
function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
function useFormat() {
  const lang = useLang()
  return useMemo(() => {
    const make = (options: Intl.DateTimeFormatOptions) => {
      const f = new Intl.DateTimeFormat(locale(lang), options)
      return (d: Date) => f.format(d)
    }
    return {
      time: make({ hour: '2-digit', minute: '2-digit' }),
      month: make({ month: 'long', year: 'numeric' }),
      day: make({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      weekday: make({ weekday: 'short' }),
      short: make({ weekday: 'short', day: 'numeric', month: 'long' }),
    }
  }, [lang])
}
type Format = ReturnType<typeof useFormat>

const timeRange = (o: Occurrence, f: Format, t: ReturnType<typeof useT>) => {
  if (o.allDay) return t('calendar.allDay')
  if (o.open) return f.time(o.start)
  return `${f.time(o.start)} – ${sameDay(o.start, o.end) ? '' : `${f.short(o.end)} `}${f.time(o.end)}`
}

export function CalendarPanel() {
  const t = useT()
  const f = useFormat()
  const now = useNow()
  const view = useStore((s) => s.settings.calendar)
  const [anchor, setAnchor] = useState(() => dayOf(new Date()))
  const links = usePersonal('calendar', () => repository().dated(APPOINTMENT, APPOINTMENT_LINKS))
  const appointments = useMemo(() => readAppointments(links.data ?? []), [links.data])

  const days = view === 'month' ? monthDays(anchor)
    : view === 'week' ? daysFrom(weekStart(anchor), 7)
      : daysFrom(anchor, view === 'day' ? 1 : AGENDA_DAYS)
  const shown = occurrences(appointments, days[0], addDays(days.at(-1)!, 1))
  const step = (n: 1 | -1) =>
    setAnchor(view === 'day' ? addDays(anchor, n) : view === 'week' ? addDays(anchor, 7 * n) : addMonths(anchor, n))
  const open = (day: Date) => {
    setAnchor(day)
    updateSettings({ calendar: 'day' })
  }
  const createHere = () => {
    const at = new Date()
    const day = view === 'month' && !sameDay(anchor, at) ? anchor : view === 'agenda' ? dayOf(at) : anchor
    const covered = view === 'day' ? sameDay(day, at) : days.some((d) => sameDay(d, at))
    create(covered && (view !== 'month' || sameDay(day, at)) ? at : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9))
  }
  return (
    <>
      <div className="panel-top">
        <div className="calendar-nav">
          <button className="icon-button" aria-label={t('calendar.prev')} title={t('calendar.prev')} onClick={() => step(-1)}><ChevronLeft /></button>
          <h3 aria-live="polite">{view === 'day' || view === 'agenda' ? f.day(anchor) : f.month(view === 'week' ? days[3] : anchor)}</h3>
          <button className="icon-button" aria-label={t('calendar.next')} title={t('calendar.next')} onClick={() => step(1)}><ChevronRight /></button>
          <button className="calendar-today" onClick={() => setAnchor(dayOf(new Date()))}>{t('calendar.today')}</button>
        </div>
        <Segments value={view} onChange={(calendar) => updateSettings({ calendar })} label={t('calendar.view')}
          options={[['month', 'calendar.month'], ['week', 'calendar.week'], ['day', 'calendar.day'], ['agenda', 'calendar.agenda']]} />
        {links.error && <p className="notice" data-tone="error">{t('calendar.failed', links.error)}</p>}
      </div>
      {view === 'month' ? <Month days={days} month={anchor.getMonth()} list={shown} now={now} f={f} onOpen={open} />
        : view === 'agenda' ? <Agenda days={days} list={shown} now={now} f={f} loading={links.loading} />
          : <Hours days={days} list={shown} now={now} f={f} onOpen={open} />}
      <div className="panel-foot">
        <button className="button" data-tone="template" onClick={createHere}><CalendarPlus />{t('calendar.create')}</button>
      </div>
    </>
  )
}

interface ViewProps {
  days: Date[]
  list: Occurrence[]
  now: Date
  f: Format
}

/** A coloured line with the time and the name; used where there is little room. */
function EventChip({ o, day, f }: { o: Occurrence; day: Date; f: Format }) {
  const t = useT()
  const { label } = useTexts(o.node)
  return (
    <button className="event-chip" data-long={isLong(o) || undefined} title={`${timeRange(o, f, t)} ${label}`} onClick={() => select(o.node)}>
      {!isLong(o) && <time>{o.start < day ? '…' : f.time(o.start)}</time>}<span>{label}</span>
    </button>
  )
}

function Month({ days, month, list, now, f, onOpen }: ViewProps & { month: number; onOpen: (d: Date) => void }) {
  const t = useT()
  return (
    <div className="panel-scroll month" style={{ '--weeks': days.length / 7 } as CSSProperties}>
      {days.slice(0, 7).map((d) => <span key={d.getTime()} className="month-head" aria-hidden>{f.weekday(d)}</span>)}
      {days.map((day) => {
        const events = onDay(list, day)
        const visible = events.length > 3 ? events.slice(0, 2) : events
        return (
          <div key={day.getTime()} className="month-day" data-out={day.getMonth() !== month || undefined} data-today={sameDay(day, now) || undefined}>
            <button className="day-number" aria-label={t('calendar.openDay', f.day(day), events.length)} aria-current={sameDay(day, now) ? 'date' : undefined}
              onClick={() => onOpen(day)}><span>{day.getDate()}</span></button>
            {visible.map((o) => <EventChip key={`${o.node}${o.start.getTime()}`} o={o} day={day} f={f} />)}
            {events.length > visible.length && <button className="event-more" tabIndex={-1} onClick={() => onOpen(day)}>+{events.length - visible.length}</button>}
          </div>
        )
      })}
    </div>
  )
}

function Hours({ days, list, now, f, onOpen }: ViewProps & { onOpen: (d: Date) => void }) {
  const t = useT()
  const scroll = useRef<HTMLDivElement>(null)
  const count = days.length
  // Opens on the useful part of the day, once: the reader's own scrolling is kept afterwards.
  useLayoutEffect(() => {
    scroll.current!.scrollTop = Math.max(0, Math.min(new Date().getHours() - 2, 14)) * HOUR
  }, [count])
  const long = list.filter(isLong)
  const columns = { '--days': count, '--hour': `${HOUR}px` } as CSSProperties
  return (
    <div className="hours" data-many={count > 1 || undefined} style={columns}>
      <div className="hours-head">
        <span />
        {days.map((day) => {
          const today = sameDay(day, now)
          return (
            <div key={day.getTime()} data-today={today || undefined}>
              {count > 1 && (
                <button className="day-number" aria-label={t('calendar.openDay', f.day(day), onDay(list, day).length)} aria-current={today ? 'date' : undefined}
                  onClick={() => onOpen(day)}><small>{f.weekday(day)}</small><span>{day.getDate()}</span></button>
              )}
              {onDay(long, day).map((o) => <EventChip key={o.node} o={o} day={day} f={f} />)}
            </div>
          )
        })}
      </div>
      <div className="hours-scroll" ref={scroll}>
        <div className="hours-labels" aria-hidden>
          {Array.from({ length: 23 }, (_, h) => <span key={h} style={{ top: (h + 1) * HOUR }}>{String(h + 1).padStart(2, '0')}:00</span>)}
        </div>
        {days.map((day) => (
          // Touching a free time starts an appointment there; the button below does it from the keyboard.
          <div key={day.getTime()} className="hours-day" data-day={day.getDate()} onClick={(e) => {
            if (e.target !== e.currentTarget) return
            const half = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / (HOUR / 2))
            create(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, half * 30))
          }}>
            {layoutDay(list, day).map((b) => <EventBlock key={`${b.occurrence.node}${b.occurrence.start.getTime()}`} b={b} f={f} />)}
            {sameDay(day, now) && <i className="now" style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR }} />}
          </div>
        ))}
      </div>
    </div>
  )
}

function EventBlock({ b, f }: { b: Block; f: Format }) {
  const t = useT()
  const { occurrence: o } = b
  const { label } = useTexts(o.node)
  const places = useLabels(o.places)
  return (
    <button className="event-block" title={`${timeRange(o, f, t)} ${label}`} data-open-end={o.open || undefined} onClick={() => select(o.node)}
      style={{
        top: (b.top / 60) * HOUR, height: ((b.bottom - b.top) / 60) * HOUR - 2,
        left: `${(b.column / b.columns) * 100}%`, width: `calc(${100 / b.columns}% - 2px)`,
      }}>
      <strong>{label}</strong><time>{timeRange(o, f, t)}</time>{places.length > 0 && <span>{places.join(', ')}</span>}
    </button>
  )
}

function Agenda({ days, list, now, f, loading }: ViewProps & { loading: boolean }) {
  const t = useT()
  const busy = days.map((day) => ({ day, events: onDay(list, day) })).filter((x) => x.events.length)
  return (
    <div className="panel-scroll agenda">
      {busy.map(({ day, events }) => (
        <section key={day.getTime()} data-today={sameDay(day, now) || undefined}>
          <h4>{f.short(day)}</h4>
          <ul className="rows">{events.map((o) => <AgendaRow key={`${o.node}${o.start.getTime()}`} o={o} f={f} />)}</ul>
        </section>
      ))}
      {!busy.length && <p className="muted hint">{t(loading ? 'entity.loading' : 'calendar.none', AGENDA_DAYS)}</p>}
    </div>
  )
}
function AgendaRow({ o, f }: { o: Occurrence; f: Format }) {
  const t = useT()
  const { label } = useTexts(o.node)
  const more = useLabels([...o.places, ...o.people])
  return (
    <li className="row agenda-row">
      <button className="row-main" onClick={() => select(o.node)}>
        <time>{timeRange(o, f, t)}</time>
        <span className="row-text">
          <span className="row-label">{label}</span>
          {more.length > 0 && <span className="row-description">{more.join(' · ')}</span>}
        </span>
        {o.period && <Repeat aria-label={t(`calendar.every.${o.period}`)} />}
      </button>
    </li>
  )
}
