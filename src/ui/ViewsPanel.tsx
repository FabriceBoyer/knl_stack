import { CalendarDays, NotebookText, Table2, TextSelect, UsersRound, type LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'
import { VIEWS, type View } from '../state/settings'
import { show, useStore } from '../state/store'
import { CalendarPanel } from './CalendarPanel'
import { useT } from './hooks'
import { JournalPanel } from './JournalPanel'
import { PeoplePanel } from './PeoplePanel'
import { TablePanel } from './TablePanel'
import { TextPanel } from './TextPanel'

const CONTENT: Record<View, [LucideIcon, ComponentType]> = {
  calendar: [CalendarDays, CalendarPanel], journal: [NotebookText, JournalPanel], people: [UsersRound, PeoplePanel], table: [Table2, TablePanel], text: [TextSelect, TextPanel],
}

/** Everything that shows the graph from one angle; the choice stands in place of the title. */
export function ViewsPanel() {
  const t = useT()
  const view = useStore((s) => s.settings.view)
  const Content = CONTENT[view][1]
  return (
    <>
      <div className="view-tabs" role="group" aria-label={t('views.choose')}>
        {VIEWS.map((v) => {
          const Icon = CONTENT[v][0]
          return <button key={v} aria-pressed={v === view} onClick={() => show('views', { view: v })}><Icon aria-hidden />{t(`view.${v}`)}</button>
        })}
      </div>
      <Content key={view} />
    </>
  )
}
