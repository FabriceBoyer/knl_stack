import { ChevronUp, ExternalLink, Link2, ListPlus, Star, Target, Waypoints, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { isPersonal, isProperty, type Claim, type EntityId, type LinkRow } from '../core/model'
import { isDraft, loadEntity, pushEntity, pushStatement, searchNear, select, toggleFavorite, useStore } from '../state/store'
import { imageUrl, readableFacts } from './facts'
import { useLabel, useLang, useLoad, useT, useTexts } from './hooks'

export function Label({ id }: { id: EntityId }) {
  return <>{useLabel(id)}</>
}

/** Shape tells node from property; a filled mark means the entity is personal. */
export function Mark({ id }: { id: EntityId }) {
  return (
    <span className="mark" data-property={isProperty(id) || undefined} data-personal={isPersonal(id) || undefined} aria-hidden />
  )
}

export function FavoriteButton({ id }: { id: EntityId }) {
  const t = useT()
  const active = useStore((s) => s.favorites.has(id))
  // A node that is not created yet cannot be a favorite.
  const draft = useStore((s) => s.items.some((i) => i.kind === 'entity' && i.entity === id && i.draft))
  const label = t(active ? 'entity.unfavorite' : 'entity.favorite')
  return (
    <button className="icon-button" disabled={draft} aria-pressed={active} aria-label={label} title={label} onClick={() => void toggleFavorite(id)}>
      <Star />
    </button>
  )
}

export function ClaimValue({ claim }: { claim: Claim }) {
  return (
    <div className="fact">
      <dt><Label id={claim.property} /></dt>
      <dd>
        {claim.url ? <a href={claim.url} target="_blank" rel="noreferrer">{claim.value} <ExternalLink /></a> : claim.value}
      </dd>
    </div>
  )
}

/** What helps to make sure this is the right entity. */
export function EntityDetails({ id }: { id: EntityId }) {
  const t = useT()
  const lang = useLang()
  const revision = useStore((s) => s.revision)
  const { description } = useTexts(id)
  const { data, error, loading } = useLoad(`${id}/${revision}`, () => loadEntity(id))
  if (loading) return <p className="muted">{t('entity.loading')}</p>
  if (error) return <p className="muted">{t('entity.failed', error)}</p>
  const aliases = data?.aliases[lang] ?? data?.aliases.en ?? []
  const facts = readableFacts(data?.claims ?? []).slice(0, 4)
  return (
    <div className="details">
      {data?.image && <img src={imageUrl(data.image, 320)} alt="" loading="lazy" onError={(e) => e.currentTarget.remove()} />}
      {description && <p>{description}</p>}
      {aliases.length > 0 && <p className="muted">{t('entity.aliases', aliases.slice(0, 5).join(', '))}</p>}
      {facts.length > 0 && <dl>{facts.map((c, i) => <ClaimValue key={i} claim={c} />)}</dl>}
      {!description && !aliases.length && !facts.length && <p className="muted">{t('entity.noDetails')}</p>}
    </div>
  )
}

export function Justifications({ ids }: { ids: EntityId[] }) {
  const t = useT()
  if (!ids.length) return null
  return (
    <div className="justifications">
      <span className="muted">{t('entity.justifiedBy')}</span>
      {ids.map((j) => (
        <button key={j} className="chip" onClick={() => select(j)}><Mark id={j} /><Label id={j} /></button>
      ))}
    </div>
  )
}

interface RowProps {
  id: EntityId
  open: boolean
  onToggle: (open: boolean) => void
  /** Set when the row stands for a link rather than for the node alone. */
  link?: LinkRow
  /** Says why the row is here. */
  note?: ReactNode
  /** Adds a button that takes the row out of its list. */
  onRemove?: (id: EntityId) => void
}

/** First press unfolds the details, second press selects. */
export function EntityRow({ id, open, onToggle, link, note, onRemove }: RowProps) {
  const t = useT()
  // The link is shown above the name already.
  const { label, description } = useTexts(id, link?.s === id ? [link.p] : undefined)
  return (
    <li className="row" data-open={open || undefined} data-mine={link?.statement ? true : undefined}>
      <div className="row-line">
      <button className="row-main" data-nav aria-expanded={open} onClick={() => (open ? select(id) : onToggle(true))}>
        <Mark id={id} />
        <span className="row-text">
          {link ? <span className="row-property"><Label id={link.p} /></span>
            : isProperty(id) && !open && <span className="row-property">{t('entity.property')}</span>}
          {note}
          <span className="row-label">{label}</span>
          {!open && description && <span className="row-description">{description}</span>}
          {open && <span className="row-id">{isDraft(id) ? t('entity.draft') : isPersonal(id) ? t('entity.personal') : id}{isProperty(id) && ` · ${t('entity.property')}`}</span>}
        </span>
      </button>
      {onRemove && (
        <button className="icon-button" aria-label={t('history.remove', label)} title={t('history.remove', label)} onClick={() => onRemove(id)}><X /></button>
      )}
      </div>
      {open && (
        <div className="row-body">
          <EntityDetails id={id} />
          {link?.statement && <Justifications ids={link.statement.justifications} />}
          <div className="row-actions">
            <button className="icon-button" data-tone="view" aria-label={t('entity.select')} title={t('entity.select')} onClick={() => select(id)}><Target /></button>
            <button className="icon-button" data-tone="stack" aria-label={t('entity.push')} title={t('entity.push')} onClick={() => pushEntity(id)}><ListPlus /></button>
            {link?.statement && (
              <button className="icon-button" data-tone="link" aria-label={t('entity.pushLink')} title={t('entity.pushLink')} onClick={() => pushStatement(link.statement!)}><Link2 /></button>
            )}
            <FavoriteButton id={id} />
            {!isProperty(id) && <button className="icon-button" data-tone="view" aria-label={t('near.around')} title={t('near.around')} onClick={() => searchNear(id)}><Waypoints /></button>}
            <button className="icon-button" aria-label={t('entity.collapse')} title={t('entity.collapse')} onClick={() => onToggle(false)}><ChevronUp /></button>
          </div>
        </div>
      )}
    </li>
  )
}

const PAGE = 30
/** A list where one entity at most is unfolded; `more` follows once every row is shown. */
export function EntityList({ rows, label, onRemove, page = PAGE, more }: { rows: { key: string; id: EntityId; link?: LinkRow; note?: ReactNode }[]; label: string; onRemove?: (id: EntityId) => void; page?: number; more?: ReactNode }) {
  const t = useT()
  const [open, setOpen] = useState<string | null>(null)
  const [limit, setLimit] = useState(page)
  return (
    <>
      <ul className="rows" aria-label={label}>
        {rows.slice(0, limit).map((r) => (
          <EntityRow key={r.key} id={r.id} link={r.link} note={r.note} onRemove={onRemove} open={open === r.key} onToggle={(o) => setOpen(o ? r.key : null)} />
        ))}
      </ul>
      {rows.length <= limit ? more : (
        <button className="button" data-nav onClick={() => setLimit(limit + 2 * PAGE)}>{t('selection.more')} ({rows.length - limit})</button>
      )}
    </>
  )
}
