import { NotebookPen } from 'lucide-react'
import { useMemo, useState } from 'react'
import { isDefaultTitle, JOURNAL_ENTRY, JOURNAL_LINKS, readJournal, type JournalEntry } from '../core/calendar'
import type { EntityId } from '../core/model'
import { dateNode } from '../core/special'
import { BUILT_IN } from '../core/templates'
import { applyTemplate, repository, select, useStore } from '../state/store'
import { Label, Mark } from './Entity'
import { useLang, usePersonal, useT, useTexts } from './hooks'

const PAGE = 30
const template = BUILT_IN.find((x) => x.id === 'journal')!
const write = (at = new Date()) => void applyTemplate(template, at)

export function JournalPanel() {
  const t = useT()
  const locale = useLang() === 'fr' ? 'fr-FR' : 'en-GB'
  const [limit, setLimit] = useState(PAGE)
  const links = usePersonal('journal', () => repository().dated(JOURNAL_ENTRY, JOURNAL_LINKS))
  const days = useMemo(() => readJournal(links.data ?? []), [links.data])
  const months = new Map<string, typeof days>()
  for (const d of days.slice(0, limit)) months.set(d.day.slice(0, -3), [...(months.get(d.day.slice(0, -3)) ?? []), d])
  return (
    <>
      <div className="panel-scroll journal">
        {links.error && <p className="notice" data-tone="error">{t('journal.failed', links.error)}</p>}
        {[...months].map(([month, list]) => (
          <section key={month}>
            <h3>{new Date(`${month}-01T12:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</h3>
            {list.map(({ day, entries }) => {
              const date = new Date(`${day}T12:00`)
              return (
                <article key={day}>
                  <DayStamp day={day} number={date.getDate()} weekday={date.toLocaleDateString(locale, { weekday: 'short' })} label={date.toLocaleDateString(locale, { dateStyle: 'full' })} />
                  <div className="journal-entries">
                    {entries.map((e) => <Entry key={e.node} entry={e} locale={locale} />)}
                  </div>
                </article>
              )
            })}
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

/** The day is a node too: it leads to everything else that happened then. */
function DayStamp({ day, number, weekday, label }: { day: string; number: number; weekday: string; label: string }) {
  const known = useStore((s) => s.summaries[dateNode(day)!.id])
  const id = dateNode(day)!.id
  useTexts(id)
  return (
    <button className="day-stamp" aria-label={label} disabled={!known} onClick={() => select(id)}><small>{weekday}</small><span>{number}</span></button>
  )
}

function Entry({ entry, locale }: { entry: JournalEntry; locale: string }) {
  const { label, description } = useTexts(entry.node)
  const about: EntityId[] = [...entry.places, ...entry.subjects]
  const time = entry.time?.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const title = !description || !isDefaultTitle(label, entry.day)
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
