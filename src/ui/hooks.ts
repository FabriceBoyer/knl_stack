import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { describedBy, describeLinks, joinDescription } from '../core/describe'
import { labelOf, pickText, type EntityId } from '../core/model'
import { translator } from '../i18n'
import { resolveLang } from '../state/settings'
import { messageOf, needSummary, useStore, type PanelId } from '../state/store'

export function useLang() {
  return useStore((s) => resolveLang(s.settings))
}
export function useT() {
  const lang = useLang()
  return useMemo(() => translator(lang), [lang])
}

export function useLabel(id: EntityId) {
  return useLabels([id])[0]
}
const NONE: EntityId[] = []
/**
 * Label and description of an entity, loaded on demand. The description goes on with what the links
 * say, apart from the properties in `skip`, shown elsewhere; `own` is only what the user wrote.
 */
export function useTexts(id: EntityId, skip = NONE) {
  const lang = useLang()
  const summary = useStore((s) => s.summaries[id])
  useEffect(() => {
    if (!summary) needSummary(id)
    else if (summary.auto !== false) describedBy(summary.links ?? [], skip).forEach(needSummary)
    // Only the content of `skip` matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, summary, skip.join()])
  // A text, so that the many changes of names elsewhere do not draw this one again.
  const auto = useStore((s) => (summary?.links && summary.auto !== false ? describeLinks(summary.links, s.summaries, lang, skip) : ''))
  const own = pickText(summary?.descriptions, lang) ?? ''
  return { label: labelOf(summary, id, lang), description: joinDescription(own, auto), own }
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

/**
 * Reads the personal graph for a panel: again after each change, and when the panel is opened,
 * as another device may have written meanwhile. The previous answer stays visible until then.
 */
export function usePersonal<T>(panel: PanelId, load: () => Promise<T>): Loaded<T> {
  const { settings: { server }, revision, status } = useStore()
  const active = useStore((s) => s.panel === panel)
  const latest = useLoad(`${server} ${revision} ${status} ${active}`, load)
  const [kept, setKept] = useState<{ server: string; data?: T }>({ server })
  if (latest.data !== undefined && latest.data !== kept.data) setKept({ server, data: latest.data })
  return { ...latest, data: latest.data ?? (kept.server === server ? kept.data : undefined) }
}

/** Dates and times in the interface language. */
export function useFormat() {
  const lang = useLang()
  return useMemo(() => {
    const make = (options: Intl.DateTimeFormatOptions) => {
      const f = new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', options)
      return (d: Date) => f.format(d)
    }
    return {
      time: make({ hour: '2-digit', minute: '2-digit' }),
      month: make({ month: 'long', year: 'numeric' }),
      day: make({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      weekday: make({ weekday: 'short' }),
      date: make({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
      short: make({ weekday: 'short', day: 'numeric', month: 'long' }),
    }
  }, [lang])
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
