import { CalendarClock, NotebookPen } from 'lucide-react'
import { useMemo, useState } from 'react'
import { isDefaultTitle, readJournal, type DayItem, type JournalDay } from '../core/calendar'
import type { EntityId } from '../core/model'
import { dateNode, toDateInput } from '../core/special'
import { BUILT_IN } from '../core/templates'
import { applyTemplate, repository, select, useStore } from '../state/store'
import { AgendaRow } from './CalendarPanel'
import { Label, Mark } from './Entity'
import { useFormat, useLabels, useLang, usePersonal, useT, useTexts } from './hooks'

const PAGE = 30
const template = BUILT_IN.find((x) => x.id === 'journal')!
const write = (at = new Date()) => void applyTemplate(template, at)

export function JournalPanel() {
  const t = useT()
  const locale = useLang() === 'fr' ? 'fr-FR' : 'en-GB'
  const [limit, setLimit] = useState(PAGE)
  const [ahead, setAhead] = useState(false)
  const links = usePersonal('views', () => repository().daily())
  const all = useMemo(() => readJournal(links.data ?? []), [links.data])
  // Appointments to come would push the journal itself off the screen: they show on request.
  const today = toDateInput(new Date())
  const future = all.filter((d) => d.day > today).length
  const days = ahead ? all : all.slice(future)
  const months = new Map<string, JournalDay[]>()
  for (const d of days.slice(0, limit)) months.set(d.day.slice(0, -3), [...(months.get(d.day.slice(0, -3)) ?? []), d])
  return (
    <>
      <div className="panel-scroll journal">
        {links.error && <p className="notice" data-tone="error">{t('journal.failed', links.error)}</p>}
        {future > 0 && (
          <button className="button" aria-expanded={ahead} onClick={() => setAhead(!ahead)}><CalendarClock />{ahead ? t('journal.hideAhead') : t('journal.ahead', future)}</button>
        )}
        {[...months].map(([month, list]) => (
          <section key={month}>
            <h3>{new Date(`${month}-01T12:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</h3>
            {list.map((d) => <Day key={d.day} content={d} locale={locale} today={d.day === today} />)}
          </section>
        ))}
        {days.length > limit && <button className="button" onClick={() => setLimit(limit + PAGE)}>{t('selection.more')}</button>}
        {!days.length && !links.error && <p className="muted hint">{t(links.loading ? 'entity.loading' : 'journal.none')}</p>}
      </div>
      <div className="panel-foot">
        <button className="button" data-tone="template" onClick={() => write()}><NotebookPen />{t('journal.create')}</button>
      </div>
    </>
  )
}

function Day({ content, locale, today }: { content: JournalDay; locale: string; today: boolean }) {
  const f = useFormat()
  const { day, appointments, entries, others } = content
  const date = new Date(`${day}T12:00`)
  return (
    <article data-today={today || undefined}>
      <DayStamp day={day} number={date.getDate()} weekday={date.toLocaleDateString(locale, { weekday: 'short' })} label={date.toLocaleDateString(locale, { dateStyle: 'full' })} />
      <div className="journal-entries">
        {appointments.length > 0 && <ul className="rows">{appointments.map((o) => <AgendaRow key={`${o.node}${o.start.getTime()}`} o={o} f={f} />)}</ul>}
        {entries.map((e) => <Entry key={e.node} entry={e} day={day} locale={locale} />)}
        {others.length > 0 && <ul className="rows">{others.map((i) => <OtherRow key={i.node} item={i} />)}</ul>}
      </div>
    </article>
  )
}

/** The day is a node too: it leads to its own page. */
function DayStamp({ day, number, weekday, label }: { day: string; number: number; weekday: string; label: string }) {
  const id = dateNode(day)!.id
  const known = useStore((s) => s.summaries[id])
  useTexts(id)
  return (
    <button className="day-stamp" aria-label={label} disabled={!known} onClick={() => select(id)}><small>{weekday}</small><span>{number}</span></button>
  )
}

function Entry({ entry, day, locale }: { entry: DayItem; day: string; locale: string }) {
  const { label, own: description } = useTexts(entry.node)
  const about: EntityId[] = [...entry.places, ...entry.subjects]
  const time = entry.time?.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const title = !description || !isDefaultTitle(label, day)
  return (
    <div className="journal-entry">
      <button className="journal-text" onClick={() => select(entry.node)}>
        {time && <time>{time}</time>}
        {title && <strong>{label}</strong>}
        {description && <span>{description}</span>}
      </button>
      {about.length > 0 && (
        <div className="chips">{about.map((id) => <button key={id} className="chip" onClick={() => select(id)}><Mark id={id} /><Label id={id} /></button>)}</div>
      )}
    </div>
  )
}

/** Already said by the row itself, or by its place. */
const SHOWN = ['P31', 'P585', 'P580']
/** Anything else linked to the day: first how, or what it is, then its name. */
function OtherRow({ item }: { item: DayItem }) {
  const { label, description } = useTexts(item.node, [...SHOWN, ...item.roles])
  const roles = useLabels(item.roles).join(', ')
  const types = useLabels(item.types).join(', ')
  const more = [roles && types, description].filter(Boolean).join(' · ')
  return (
    <li className="row agenda-row">
      <button className="row-main" onClick={() => select(item.node)}>
        <time>{roles || types}</time>
        <span className="row-text">
          <span className="row-label">{label}</span>
          {more && <span className="row-description">{more}</span>}
        </span>
      </button>
    </li>
  )
}
