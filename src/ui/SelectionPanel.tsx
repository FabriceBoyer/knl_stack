import { ChevronLeft, ChevronRight, ListPlus, PencilLine, Search } from 'lucide-react'
import { useState } from 'react'
import { isPersonal, isProperty, tripleKey, type EntityId, type LinkRow } from '../core/model'
import { action, isEnabled } from '../state/actions'
import { currentSelection, focusSearch, isDraft, loadEntity, pushEntity, repository, stepSelection, useStore, wikidata } from '../state/store'
import { ClaimValue, EntityList, FavoriteButton, Mark } from './Entity'
import { imageUrl, readableFacts } from './facts'
import { arrowNavigation, useLang, useLoad, useT, useTexts } from './hooks'

export function SelectionPanel() {
  const t = useT()
  const id = useStore(currentSelection)
  if (!id) {
    return (
      <div className="panel-scroll empty">
        <h3>{t('selection.empty')}</h3>
        <p className="muted">{t('selection.emptyHint')}</p>
        <button className="button" data-tone="view" onClick={() => focusSearch()}><Search />{t('action.showSearch')}</button>
      </div>
    )
  }
  return <Selection key={id} id={id} />
}

/** "Instance of" and "subclass of" say most about an entity: they come first. */
const FIRST = ['P31', 'P279']
const rank = (p: EntityId) => (FIRST.indexOf(p) + FIRST.length + 1) % (FIRST.length + 1)

function Selection({ id }: { id: EntityId }) {
  const t = useT()
  const lang = useLang()
  const { label, description } = useTexts(id)
  const { position, trail, revision, settings } = useStore()
  useStore((s) => s.items) // The edit button depends on whether the node is still a draft.
  const [linkerLimit, setLinkerLimit] = useState<50 | 500>(50)

  const entity = useLoad(`${id}/${revision}/${settings.api}`, () => loadEntity(id))
  const mine = useLoad(`${id}/${revision}/${settings.server}`, () => repository().statementsAbout(id))
  const remote = useLoad(`${id}/${revision}/${linkerLimit}/${settings.sparql}`, async () =>
    isPersonal(id) ? [] : wikidata.linkers(id, linkerLimit),
  )

  const personal = mine.data ?? []
  const mineKeys = new Set(personal.map(tripleKey))
  const unique = (rows: LinkRow[]) => [...new Map(rows.map((r) => [tripleKey(r), r])).values()]
  const outgoing: LinkRow[] = unique([
    ...personal.filter((s) => s.s === id).map((s) => ({ ...s, statement: s })),
    ...(entity.data?.claims ?? [])
      .flatMap((c) => (c.target ? [{ s: id, p: c.property, o: c.target }] : []))
      .filter((l) => !mineKeys.has(tripleKey(l)))
      .sort((a, b) => rank(a.p) - rank(b.p)),
  ])
  // A personal property lists the links that use it, on the incoming side.
  const incoming: LinkRow[] = unique([
    ...personal.filter((s) => s.o === id || (s.p === id && s.s !== id)).map((s) => ({ ...s, statement: s })),
    ...(remote.data ?? []).filter((l) => !mineKeys.has(tripleKey(l))),
  ])
  const facts = readableFacts(entity.data?.claims ?? [])
  const aliases = entity.data?.aliases[lang] ?? []
  const edit = action('editNode')

  return (
    <>
      <div className="panel-top selection-nav">
        <button className="icon-button" disabled={position <= 0} aria-label={t('selection.prev')} title={t('selection.prev')} onClick={() => stepSelection(-1)}><ChevronLeft /></button>
        <span className="muted"><Mark id={id} /> {isDraft(id) ? t('entity.draft') : isPersonal(id) ? t('entity.personal') : id}{isProperty(id) && ` · ${t('entity.property')}`}</span>
        <button className="icon-button" disabled={position >= trail.length - 1} aria-label={t('selection.next')} title={t('selection.next')} onClick={() => stepSelection(1)}><ChevronRight /></button>
      </div>
      <div className="panel-scroll" onKeyDown={arrowNavigation}>
        <header className="selection-head">
          {entity.data?.image && <img src={imageUrl(entity.data.image, 320)} alt="" onError={(e) => e.currentTarget.remove()} />}
          <div>
            <h3>{label}</h3>
            {description && <p>{description}</p>}
            {aliases.length > 0 && <p className="muted">{t('entity.aliases', aliases.slice(0, 6).join(', '))}</p>}
          </div>
        </header>
        {entity.loading && <p className="muted" role="status">{t('entity.loading')}</p>}
        {entity.error && <p className="notice" data-tone="error">{t('entity.failed', entity.error)}</p>}
        {facts.length > 0 && (
          <details className="facts">
            <summary>{t('selection.facts', facts.length)}</summary>
            <dl>{facts.map((c, i) => <ClaimValue key={i} claim={c} />)}</dl>
          </details>
        )}
        <div className="columns">
          <section>
            <h4>{t('selection.linkers')}</h4>
            <EntityList rows={incoming.map((l) => ({ key: tripleKey(l), id: l.s, link: l }))} label={t('selection.linkers')} />
            {remote.loading && <p className="muted" role="status">{t('entity.loading')}</p>}
            {remote.error && <p className="muted">{t('selection.linksFailed')}</p>}
            {!remote.loading && !remote.error && !incoming.length && <p className="muted">{t('selection.none')}</p>}
            {remote.data?.length === 50 && linkerLimit === 50 && (
              <button className="button" data-nav onClick={() => setLinkerLimit(500)}>{t('selection.more')}</button>
            )}
          </section>
          <section>
            <h4>{t('selection.links')}</h4>
            <EntityList rows={outgoing.map((l) => ({ key: tripleKey(l), id: l.o, link: l }))} label={t('selection.links')} />
            {!entity.loading && !outgoing.length && <p className="muted">{t('selection.none')}</p>}
          </section>
        </div>
      </div>
      <div className="panel-foot foot-row">
        <button className="button" data-tone="stack" onClick={() => pushEntity(id)}><ListPlus />{t('entity.push')}</button>
        {isEnabled(edit) && (
          <button className="icon-button" data-tone="stackable" aria-label={t('form.edit')} title={t('form.edit')} onClick={edit.run}><PencilLine /></button>
        )}
        <FavoriteButton id={id} />
      </div>
    </>
  )
}
