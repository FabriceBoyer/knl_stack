import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { labelOf, pickText, type EntityId } from '../core/model'
import { translator } from '../i18n'
import { resolveLang } from '../state/settings'
import { messageOf, needSummary, useStore } from '../state/store'

export function useLang() {
  return useStore((s) => resolveLang(s.settings))
}
export function useT() {
  const lang = useLang()
  return useMemo(() => translator(lang), [lang])
}

/** Label and description of an entity, loaded on demand. */
export function useTexts(id: EntityId) {
  const lang = useLang()
  const summary = useStore((s) => s.summaries[id])
  useEffect(() => {
    if (!summary) needSummary(id)
  }, [id, summary])
  return { label: labelOf(summary, id, lang), description: pickText(summary?.descriptions, lang) ?? '' }
}
export function useLabels(ids: EntityId[]): string[] {
  const lang = useLang()
  const summaries = useStore((s) => s.summaries)
  useEffect(() => ids.forEach(needSummary))
  return ids.map((id) => labelOf(summaries[id], id, lang))
}

export interface Loaded<T> {
  data?: T
  error?: string
  loading: boolean
}
/** Runs `load` each time `key` changes, and ignores answers that arrive too late. */
export function useLoad<T>(key: string, load: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { key: string }>({ key: '', loading: true })
  useEffect(() => {
    let current = true
    load().then(
      (data) => current && setState({ key, data, loading: false }),
      (e) => current && setState({ key, error: messageOf(e), loading: false }),
    )
    return () => {
      current = false
    }
    // `key` identifies what `load` reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state.key === key ? state : { loading: true }
}

export function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

/** Up/down arrows move between the [data-nav] elements of a container, and loop. */
export function arrowNavigation(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-nav]:not(:disabled)')]
  if (!all.length) return
  e.preventDefault()
  const at = all.indexOf(document.activeElement as HTMLElement)
  const next = e.key === 'ArrowDown' ? at + 1 : at < 0 ? all.length - 1 : at - 1
  all[(next + all.length) % all.length].focus()
}
