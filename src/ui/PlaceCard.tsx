import { Clock, ExternalLink, MapPinned } from 'lucide-react'
import { useState } from 'react'
import type { EntityId } from '../core/model'
import { placeDetails } from '../core/placeDetails'
import { placePage } from '../core/places'
import { useLang, useLoad, useT } from './hooks'

/** Opening hours, telephone, web site: what OpenStreetMap says of a place today. */
export function PlaceCard({ id, located }: { id: EntityId; located: boolean }) {
  const t = useT()
  const [asked, setAsked] = useState(false)
  // For an entity of Wikidata, the search is heavier and often useless: on request only.
  if (placePage(id) || asked) return <Card id={id} />
  return located ? <button className="button place-ask" data-tone="tool" onClick={() => setAsked(true)}><MapPinned />{t('place.ask')}</button> : null
}

function Card({ id }: { id: EntityId }) {
  const t = useT()
  const lang = useLang()
  const [attempt, setAttempt] = useState(0)
  const { data, loading, error } = useLoad(`place/${id}/${lang}/${attempt}`, () => placeDetails(id, lang))
  if (loading) return <p className="muted" role="status">{t('place.loading')}</p>
  if (error) return <div className="notice" data-tone="error">{t('place.failed', error)}<button className="button" onClick={() => setAttempt(attempt + 1)}>{t('status.retry')}</button></div>
  if (!data) return <p className="muted">{t('place.none')}</p>
  return (
    <section className="place-card" aria-label={t('place.title')}>
      <h3><Clock aria-hidden />{t('place.title')}</h3>
      {data.rows.length > 0 ? (
        <dl>
          {data.rows.map((r, i) => (
            <div className="fact" key={i}>
              <dt>{t(`place.${r.detail}`)}</dt>
              <dd>{r.url ? <a href={r.url} target={r.url.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">{r.value}</a> : r.value}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="muted">{t('place.empty')}</p>}
      <p className="muted credit">
        © <a href={data.page} target="_blank" rel="noopener noreferrer">OpenStreetMap<ExternalLink aria-hidden /></a> · {data.site}
        {data.changed && ` · ${t('place.changed', new Date(`${data.changed}T12:00`).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { dateStyle: 'medium' }))}`}
      </p>
    </section>
  )
}
