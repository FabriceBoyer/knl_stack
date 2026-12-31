import { Layers, Plus, Search, Target, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { isProperty, isWikidata, type EntityId, type Triple } from '../core/model'
import { nearby, type Near } from '../core/near'
import { currentSelection, repository, setAnchors, useStore, wikidata } from '../state/store'
import { EntityList, Label, Mark } from './Entity'
import { arrowNavigation, useLabels, useLoad, usePersonal, useT, useTexts } from './hooks'
import { useSearch } from './useSearch'

/** Every direct Wikidata link of an entity, both ways. One way failing still leaves the other. */
async function wikidataLinks(id: EntityId): Promise<Triple[]> {
  const [entity, linkers] = await Promise.allSettled([wikidata.entity(id), wikidata.linkers(id, 500)])
  if (entity.status === 'rejected' && linkers.status === 'rejected') throw entity.reason
  const claims = entity.status === 'fulfilled' ? entity.value?.claims ?? [] : []
  return [
    ...claims.flatMap((c) => (c.target ? [{ s: id, p: c.property, o: c.target }] : [])),
    ...(linkers.status === 'fulfilled' ? linkers.value : []),
  ]
}

/** Finds entities by what they are linked to, rather than by name. */
export function NearSearch() {
  const t = useT()
  const anchors = useStore((s) => s.anchors)
  const own = usePersonal('search', () => repository().links())
  const remoteIds = anchors.filter(isWikidata)
  const remote = useLoad(`near/${remoteIds.join()}`, async () => (await Promise.all(remoteIds.map(wikidataLinks))).flat())
  const mine = useMemo(() => nearby(anchors, own.data ?? []), [anchors, own.data])
  const others = useMemo(() => {
    const shown = new Set(mine.map((n) => n.id))
    return nearby(remoteIds, remote.data ?? [], 1).filter((n) => !shown.has(n.id))
    // The ids follow from the anchors.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchors, mine, remote.data])
  const group = (name: 'personal' | 'wikidata', list: Near[]) => list.length > 0 && (
    <section>
      <h3>{t(`search.group.${name}`)}</h3>
      <EntityList key={anchors.join()} label={t(`search.group.${name}`)} rows={list.map((n) => ({ key: n.id, id: n.id, note: <Reasons near={n} /> }))} />
    </section>
  )
  const loading = anchors.length > 0 && (own.loading || remote.loading)
  return (
    <>
      <div className="panel-top"><Anchors /></div>
      <div className="panel-scroll search-results" onKeyDown={arrowNavigation}>
        {anchors.length === 0 ? <p className="muted hint">{t('near.start')}</p> : (
          <>
            {group('personal', mine)}
            {group('wikidata', others)}
            {loading && <p className="muted" role="status">{t('search.loading')}</p>}
            {own.error && <p className="notice" data-tone="error">{t('table.failed', own.error)}</p>}
            {remote.error && <p className="notice" data-tone="error">{t('search.failed', remote.error)}</p>}
            {!loading && !mine.length && !others.length && !own.error && !remote.error && <p className="muted hint">{t('near.none')}</p>}
          </>
        )}
      </div>
    </>
  )
}

/** Why it is here: "Bob · employeur", or "Alice · via ACME". */
function Reasons({ near }: { near: Near }) {
  const t = useT()
  const shown = near.paths.slice(0, 3)
  const from = useLabels(shown.map((p) => p.from))
  const how = useLabels(shown.map((p) => p.via ?? p.p ?? ''))
  return (
    <span className="row-property">
      {shown.map((p, i) => `${from[i]} · ${p.via ? t('near.via', how[i]) : p.p ? how[i] : t('near.justifies')}`).join(' ; ')}
      {near.paths.length > shown.length && ` ; +${near.paths.length - shown.length}`}
    </span>
  )
}

function Anchors() {
  const t = useT()
  const anchors = useStore((s) => s.anchors)
  const selected = useStore((s) => currentSelection(s))
  const items = useStore((s) => s.items)
  const [text, setText] = useState('')
  const { groups, loading } = useSearch(text, 'nodes')
  const labels = useLabels(anchors)
  const add = (...ids: EntityId[]) => {
    setAnchors([...new Set([...anchors, ...ids])])
    setText('')
  }
  const stacked = [...new Set(items.flatMap((i) => (i.kind === 'entity' && !i.draft && !isProperty(i.entity) ? [i.entity] : [])))].filter((id) => !anchors.includes(id))
  const offered = selected && !isProperty(selected) && !anchors.includes(selected) ? selected : undefined
  const found = groups.flatMap((g) => g.ids).filter((id) => !anchors.includes(id)).slice(0, 6)
  return (
    <>
      {anchors.length > 0 && (
        <div className="chips" role="group" aria-label={t('near.anchors')}>
          {anchors.map((id, i) => (
            <button key={id} className="chip" data-anchor aria-label={t('near.remove', labels[i])} onClick={() => setAnchors(anchors.filter((a) => a !== id))}><Mark id={id} /><span className="clip">{labels[i]}</span><X aria-hidden /></button>
          ))}
        </div>
      )}
      <div className="search-field">
        <Search aria-hidden />
        <input type="search" autoComplete="off" aria-label={t('near.add')} placeholder={t('near.add')} value={text} onChange={(e) => setText(e.target.value)} />
        {text && <button className="icon-button" aria-label={t('search.clear')} title={t('search.clear')} onClick={() => setText('')}><X /></button>}
      </div>
      {text.trim() ? (
        <ul className="results finder-results">
          {found.map((id) => <Candidate key={id} id={id} onPick={() => add(id)} />)}
          {loading && <li className="muted hint" role="status">{t('search.loading')}</li>}
          {!loading && !found.length && <li className="muted hint">{t('search.none', text.trim())}</li>}
        </ul>
      ) : (offered || stacked.length > 0) && (
        <div className="chips">
          {offered && <button className="chip" onClick={() => add(offered)}><Target aria-hidden /><span className="clip">{t('near.selection')} : <Label id={offered} /></span></button>}
          {stacked.length > 0 && <button className="chip" onClick={() => add(...stacked)}><Layers aria-hidden />{t('near.stack', stacked.length)}</button>}
        </div>
      )}
    </>
  )
}
function Candidate({ id, onPick }: { id: EntityId; onPick: () => void }) {
  const { label, description } = useTexts(id)
  return <li><button className="row-main" data-nav onClick={onPick}><Mark id={id} /><span className="row-text"><span className="row-label">{label}</span><span className="row-description">{description}</span></span><Plus aria-hidden /></button></li>
}
