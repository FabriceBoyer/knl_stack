import { ExternalLink, Map as MapIcon, Navigation } from 'lucide-react'
import type { EntityId } from '../core/model'
import { placePage } from '../core/places'
import type { NodeText } from '../core/stack'
import { draftOf, useStore } from '../state/store'
import { Mark } from './Entity'
import { useT, useTexts } from './hooks'
import { usePlaces } from './usePlaces'

export function Credit() {
  return <p className="muted credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a></p>
}

/** The end of a list of choices: one more source, for addresses. */
export function PlaceChoices({ text, onPick }: { text: string; onPick: (id: EntityId, draft?: NodeText) => void }) {
  const t = useT()
  const places = usePlaces(text)
  if (!places.name) return null
  if (!places.current) return <li><button className="row-main more-source" onClick={places.ask}><MapIcon aria-hidden /><span className="row-label">{t('places.ask')}</span></button></li>
  return (
    <>
      {places.ids.map((id) => <PlaceChoice key={id} id={id} onPick={() => onPick(id, draftOf(id))} />)}
      <li className="muted hint" role="status">
        {places.loading ? t('search.loading') : places.error ? t('places.failed', places.error) : places.ids.length ? <Credit /> : t('search.none', places.name)}
      </li>
    </>
  )
}
function PlaceChoice({ id, onPick }: { id: EntityId; onPick: () => void }) {
  const { label, description } = useTexts(id)
  return <li><button className="row-main" onClick={onPick}><Mark id={id} /><span className="row-text"><span className="row-label">{label}</span><span className="row-description">{description}</span></span></button></li>
}

/** Where it is: on the map site, or in the navigation application of the phone. */
export function PlaceLinks({ id }: { id: EntityId }) {
  const t = useT()
  const place = useStore((s) => s.summaries[id]?.place)
  const page = placePage(id)
  if (!place) return null
  const at = `${place.lat},${place.lon}`
  return (
    <div className="event-tools">
      <a className="button" data-tone="tool" href={`geo:${at}?q=${at}`}><Navigation />{t('places.navigate')}</a>
      {page && <a className="button" data-tone="tool" href={page} target="_blank" rel="noopener noreferrer"><ExternalLink />OpenStreetMap</a>}
    </div>
  )
}
