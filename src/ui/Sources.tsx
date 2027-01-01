import { BookOpen, Building2, ExternalLink, Map as MapIcon, Navigation, ShoppingBasket, type LucideIcon } from 'lucide-react'
import type { EntityId } from '../core/model'
import { origin, SOURCES, sources, type SourceId } from '../core/sources'
import type { NodeText } from '../core/stack'
import { draftOf, useStore } from '../state/store'
import { Mark } from './Entity'
import { useT, useTexts } from './hooks'
import { useSource } from './useSource'

const ICONS: Record<SourceId, LucideIcon> = { osm: MapIcon, companies: Building2, books: BookOpen, food: ShoppingBasket }
export function SourceIcon({ source }: { source: SourceId }) {
  const Icon = ICONS[source]
  return <Icon aria-hidden />
}

export function Credit({ source }: { source: SourceId }) {
  return <p className="muted credit">© <a href={sources[source].home} target="_blank" rel="noreferrer">{sources[source].site}</a></p>
}

/** The end of a list of choices: the other sources, one at a time. */
export function SourceChoices({ text, onPick }: { text: string; onPick: (id: EntityId, draft?: NodeText) => void }) {
  const t = useT()
  const { name, source, ask, ids, loading, error } = useSource(text)
  if (!name) return null
  return (
    <>
      <li className="other-sources" role="group" aria-label={t('source.elsewhere')}>
        <span className="muted">{t('source.elsewhere')}</span>
        <div className="chips">
          {SOURCES.map((s) => <button key={s} type="button" className="chip" aria-pressed={source === s} onClick={() => ask(s)}><SourceIcon source={s} />{t(`source.${s}`)}</button>)}
        </div>
      </li>
      {ids.map((id) => <SourceChoice key={id} id={id} onPick={() => onPick(id, draftOf(id))} />)}
      {source && (
        <li className="muted hint" role="status">
          {loading ? t('search.loading') : error ? t('source.failed', sources[source].site, error) : ids.length ? <Credit source={source} /> : t('search.none', name)}
        </li>
      )}
    </>
  )
}
function SourceChoice({ id, onPick }: { id: EntityId; onPick: () => void }) {
  const { label, description } = useTexts(id)
  return <li><button className="row-main" onClick={onPick}><Mark id={id} /><span className="row-text"><span className="row-label">{label}</span><span className="row-description">{description}</span></span></button></li>
}

/** Its page where it was found, and the way there in the navigation application of the phone. */
export function SourceLinks({ id }: { id: EntityId }) {
  const t = useT()
  const place = useStore((s) => s.summaries[id]?.place)
  const from = origin(id)
  if (!place && !from) return null
  const at = place && `${place.lat},${place.lon}`
  return (
    <div className="event-tools">
      {at && <a className="button" data-tone="tool" href={`geo:${at}?q=${at}`}><Navigation />{t('source.navigate')}</a>}
      {from && <a className="button" data-tone="tool" href={from.page} target="_blank" rel="noopener noreferrer"><ExternalLink />{from.site}</a>}
    </div>
  )
}
