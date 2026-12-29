import { ChevronDown, ChevronUp, Layers, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { fold, type EntityId } from '../core/model'
import { entitiesOf, parseStack } from '../core/stack'
import { forgetApplied, parseItems, repository, restack } from '../state/store'
import { useLabels, useLang, usePersonal, useT } from './hooks'

/** Stacks already written to the graph, latest first, to be used again. */
export function AppliedStacks({ text }: { text: string }) {
  const t = useT()
  const locale = useLang() === 'fr' ? 'fr-FR' : 'en-GB'
  const [open, setOpen] = useState<string | null>(null)
  const { data, error, loading } = usePersonal('history', () => repository().applied())
  const stacks = useMemo(() => (data ?? []).map(({ id, at, json }) => {
    const items = parseItems(json)
    // The creations are implied by the links that follow them.
    const all = parseStack(items).steps
    const links = all.filter((s) => s.type !== 'createNode')
    return { id, at, items, steps: links.length ? links : all }
  }), [data])

  const ids = [...new Set(stacks.flatMap((s) => s.steps.flatMap(entitiesOf)))]
  const labels = useLabels(ids)
  const names = new Map(ids.map((id, i) => [id, labels[i]]))
  // A node deleted since then only keeps the name written in the stack.
  for (const s of stacks) for (const i of s.items) {
    if (i.kind === 'entity' && i.draft && names.get(i.entity) === i.entity) names.set(i.entity, i.draft.label)
  }
  const name = (id: EntityId) => names.get(id) ?? id

  const words = fold(text).split(/\s+/).filter(Boolean)
  const shown = stacks.map((s) => ({
    ...s, title: [...new Set(s.steps.map((x) => entitiesOf(x)[0]))].map(name),
    lines: s.steps.map((x) => t(`step.${x.type}`, ...entitiesOf(x).map(name), ...(x.type === 'editNode' ? [x.text.label] : []))),
  })).filter((s) => words.every((w) => fold(s.lines.join(' ')).includes(w)))

  if (error) return <p className="notice" data-tone="error">{t('selection.mineFailed', error)}</p>
  if (!shown.length) return <p className="muted hint">{loading ? t('entity.loading') : stacks.length ? t('search.none', text.trim()) : t('history.empty.applied')}</p>
  return (
    <ul className="rows" aria-label={t('history.applied')}>
      {shown.map((s) => {
        const date = new Date(s.at).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
        return (
          <li key={s.id} className="row applied" data-open={open === s.id || undefined}>
            <div className="row-line">
              <button className="row-main" data-nav aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                {open === s.id ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
                <span className="row-text">
                  <span className="row-label">{s.title.slice(0, 3).join(', ')}{s.title.length > 3 && ' …'}</span>
                  <span className="row-description">{t('history.appliedInfo', date, s.steps.length)}</span>
                </span>
              </button>
              <button className="restack" onClick={() => void restack(s.items)}><Layers aria-hidden />{t('history.restack')}</button>
              <button className="icon-button" aria-label={t('history.remove', s.title[0] ?? date)} title={t('history.remove', s.title[0] ?? date)} onClick={() => void forgetApplied(s.id)}><X /></button>
            </div>
            {open === s.id && <ul className="row-body applied-steps">{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
          </li>
        )
      })}
    </ul>
  )
}
