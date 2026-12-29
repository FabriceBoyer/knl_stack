import { useState } from 'react'
import { forgetFromHistory, newestFirst, useStore } from '../state/store'
import type { Dated } from '../core/repository'
import { AppliedStacks } from './AppliedStacks'
import { EntityList } from './Entity'
import { arrowNavigation, useLabels, useT } from './hooks'
import { SearchField, Segments } from './SearchPanel'
import { useLocalMatches } from './useSearch'

const NONE: Dated = new Map()

export function HistoryPanel() {
  const t = useT()
  const [text, setText] = useState('')
  const tab = useStore((s) => s.historyTab)
  const dated = useStore((s) => (tab === 'favorites' ? s.favorites : tab === 'nav' ? s.visited : tab === 'stack' ? s.stacked : NONE))
  const all = newestFirst(dated)
  // Rows hidden by the filter need their names too, or they could never match.
  useLabels(all)
  const ids = useLocalMatches(all, text)
  return (
    <>
      <div className="panel-top">
        <SearchField value={text} onChange={setText} label={t('history.search')} placeholder={t('history.search')} />
        <Segments
          value={tab} onChange={(historyTab) => useStore.setState({ historyTab })} label={t('panel.history')}
          options={[['favorites', 'history.favorites'], ['nav', 'history.nav'], ['stack', 'history.stack'], ['applied', 'history.applied']]}
        />
      </div>
      <div className="panel-scroll" onKeyDown={arrowNavigation}>
        {tab === 'applied' ? <AppliedStacks text={text} /> : ids.length ? <EntityList key={tab} rows={ids.map((id) => ({ key: id, id }))}
          onRemove={tab === 'favorites' ? undefined : (id) => void forgetFromHistory(id, tab === 'nav' ? 'lastVisited' : 'lastStacked')} label={t(`history.${tab}`)} />
          : <p className="muted hint">{all.length ? t('search.none', text.trim()) : t(`history.empty.${tab}`)}</p>}
      </div>
    </>
  )
}
