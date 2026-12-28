import { forgetFromHistory, newestFirst, useStore } from '../state/store'
import { EntityList } from './Entity'
import { arrowNavigation, useT } from './hooks'
import { Segments } from './SearchPanel'

export function HistoryPanel() {
  const t = useT()
  const tab = useStore((s) => s.historyTab)
  const dated = useStore((s) => (tab === 'favorites' ? s.favorites : tab === 'nav' ? s.visited : s.stacked))
  const ids = newestFirst(dated)
  return (
    <>
      <div className="panel-top">
        <Segments
          value={tab} onChange={(historyTab) => useStore.setState({ historyTab })} label={t('panel.history')}
          options={[['favorites', 'history.favorites'], ['nav', 'history.nav'], ['stack', 'history.stack']]}
        />
      </div>
      <div className="panel-scroll" onKeyDown={arrowNavigation}>
        {ids.length ? <EntityList key={tab} rows={ids.map((id) => ({ key: id, id }))}
          onRemove={tab === 'favorites' ? undefined : (id) => void forgetFromHistory(id, tab === 'nav' ? 'lastVisited' : 'lastStacked')} label={t(`history.${tab}`)} />
          : <p className="muted hint">{t(`history.empty.${tab}`)}</p>}
      </div>
    </>
  )
}
