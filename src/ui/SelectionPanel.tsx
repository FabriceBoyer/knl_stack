import { BellPlus, CalendarArrowDown, ChevronLeft, ChevronRight, ExternalLink, FileText, Globe, ListPlus, PencilLine, Search, UserRound } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { isPersonal, isProperty, tripleKey, wikidataPage, type EntityId, type LinkRow } from '../core/model'
import { APPOINTMENT } from '../core/calendar'
import { BUILT_IN } from '../core/templates'
import { fileUrl, isDirect, openFile } from '../state/importer'
import { exportCalendar } from '../state/reminders'
import { action, isEnabled } from '../state/actions'
import { applyTemplate, currentSelection, focusSearch, isDraft, loadEntity, pushEntity, repository, show, stepSelection, useStore, wikidata } from '../state/store'
import { ClaimValue, EntityList, FavoriteButton, Mark } from './Entity'
import { imageUrl, readableFacts } from './facts'
import { PlaceCard } from './PlaceCard'
import { SourceLinks } from './Sources'
import { arrowNavigation, useLang, useLoad, useT, useTexts } from './hooks'

const reminder = BUILT_IN.find((x) => x.id === 'reminder')!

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
  const file = useStore((s) => s.summaries[id]?.file)
  const direct = useStore((s) => isDirect(s.settings))
  const [linkerLimit, setLinkerLimit] = useState<50 | 500>(50)

  const entity = useLoad(`${id}/${revision}/${settings.api}`, () => loadEntity(id))
  const mine = useLoad(`${id}/${revision}/${settings.server}`, () => repository().statementsAbout(id))
  const [attempt, setAttempt] = useState(0)
  const remote = useLoad(`${id}/${revision}/${attempt}/${linkerLimit}/${settings.sparql}`, async () =>
    isPersonal(id) ? [] : wikidata.linkers(id, linkerLimit),
  )

  const personal = mine.data ?? []
  const mineKeys = new Set(personal.map(tripleKey))
  const unique = (rows: LinkRow[]) => [...new Map(rows.map((r) => [tripleKey(r), r])).values()]
  const myOutgoing: LinkRow[] = personal.filter((s) => s.s === id).map((s) => ({ ...s, statement: s }))
  // A personal property lists the links that use it, on the incoming side.
  const myIncoming: LinkRow[] = personal.filter((s) => s.o === id || (s.p === id && s.s !== id)).map((s) => ({ ...s, statement: s }))
  const outgoing: LinkRow[] = unique(
    (entity.data?.claims ?? [])
      .flatMap((c) => (c.target ? [{ s: id, p: c.property, o: c.target }] : []))
      .filter((l) => !mineKeys.has(tripleKey(l)))
      .sort((a, b) => rank(a.p) - rank(b.p)),
  )
  const incoming: LinkRow[] = unique((remote.data ?? []).filter((l) => !mineKeys.has(tripleKey(l))))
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
        <SourceLinks id={id} />
        <PlaceCard id={id} located={entity.data?.claims.some((c) => c.property === 'P625') ?? false} />
        {file && (
          <div className="event-tools">
            {direct ? <button className="button" data-tone="tool" onClick={() => void openFile(file)}><FileText />{t('import.open')}</button>
              : <a className="button" data-tone="tool" href={fileUrl(file.path)} target="_blank" rel="noopener noreferrer"><FileText />{t('import.open')}</a>}
          </div>
        )}
        {personal.some((s) => s.s === id && s.p === 'P31' && s.o === APPOINTMENT) && (
          <div className="event-tools">
            <button className="button" data-tone="template" onClick={() => void applyTemplate(reminder, new Date(), { event: id })}><BellPlus />{t('reminders.add')}</button>
            <button className="button" data-tone="tool" onClick={() => void exportCalendar(id)}><CalendarArrowDown />{t('reminders.export')}</button>
          </div>
        )}
        {entity.loading && <p className="muted" role="status">{t('entity.loading')}</p>}
        {entity.error && <p className="notice" data-tone="error">{t('entity.failed', entity.error)}</p>}
        {facts.length > 0 && (
          <details className="facts">
            <summary>{t('selection.facts', facts.length)}</summary>
            <dl>{facts.map((c, i) => <ClaimValue key={i} claim={c} />)}</dl>
          </details>
        )}
        {mine.error && <p className="notice" data-tone="error">{t('selection.mineFailed', mine.error)}</p>}
        {(personal.length > 0 || isPersonal(id)) && (
          <section className="links" data-mine aria-label={t('selection.mine')}>
            <h3><UserRound aria-hidden />{t('selection.mine')}</h3>
            <div className="directions">
              <LinkBlock title={t('selection.linkers')} rows={myIncoming} side="s" loading={mine.loading} />
              <LinkBlock title={t('selection.links')} rows={myOutgoing} side="o" loading={mine.loading} />
            </div>
          </section>
        )}
        {!isPersonal(id) && (
          <section className="links" aria-label="Wikidata">
            <h3>
              <a href={wikidataPage(id)} target="_blank" rel="noopener noreferrer" title={t('action.openWikidata')}><Globe aria-hidden />Wikidata<ExternalLink aria-hidden /></a>
            </h3>
            <div className="directions">
              <LinkBlock title={t('selection.linkers')} rows={incoming} side="s" loading={remote.loading} error={remote.error} onRetry={() => setAttempt(attempt + 1)}>
                {remote.data?.length === 50 && linkerLimit === 50 && (
                  <button className="button" data-nav onClick={() => setLinkerLimit(500)}>{t('selection.more')}</button>
                )}
              </LinkBlock>
              <LinkBlock title={t('selection.links')} rows={outgoing} side="o" loading={entity.loading} />
            </div>
          </section>
        )}
      </div>
      <div className="panel-foot foot-row">
        <button className="button" data-tone="stack" onClick={() => {
          pushEntity(id)
          show('stack')
        }}><ListPlus />{t('entity.push')}</button>
        {isEnabled(edit) && (
          <button className="icon-button" data-tone="stackable" aria-label={t('form.edit')} title={t('form.edit')} onClick={edit.run}><PencilLine /></button>
        )}
        <FavoriteButton id={id} />
      </div>
    </>
  )
}

/** Few rows at first, so that the outgoing links stay within reach under the incoming ones. */
const FIRST_ROWS = 8
function LinkBlock({ title, rows, side, loading, error, onRetry, children }: {
  title: string
  rows: LinkRow[]
  /** End of the link to display: its subject or its object. */
  side: 's' | 'o'
  loading: boolean
  error?: string
  onRetry?: () => void
  children?: ReactNode
}) {
  const t = useT()
  return (
    <section>
      <h4>{title}</h4>
      <EntityList rows={rows.map((l) => ({ key: tripleKey(l), id: l[side], link: l }))} label={title} page={FIRST_ROWS} more={children} />
      {loading && <p className="muted" role="status">{t('entity.loading')}</p>}
      {error && (
        <div className="notice" data-tone="error">
          {t('selection.linksFailed', error)}
          <button className="button" onClick={onRetry}>{t('status.retry')}</button>
        </div>
      )}
      {!loading && !error && !rows.length && <p className="muted">{t('selection.none')}</p>}
    </section>
  )
}
