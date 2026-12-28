import { CirclePlus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { fold, isProperty, type EntityId } from '../core/model'
import { expectsProperty } from '../core/stack'
import type { Key } from '../i18n'
import { newestFirst, repository, useStore, wikidata } from '../state/store'
import { EntityList } from './Entity'
import { arrowNavigation, useDebounced, useLang, useLoad, useT } from './hooks'

type Kind = 'all' | 'nodes' | 'properties'

/** Matches the labels already in memory, in any language. */
function useLocalMatches(ids: EntityId[], text: string) {
  const summaries = useStore((s) => s.summaries)
  const words = fold(text).split(/\s+/).filter(Boolean)
  return ids.filter((id) => {
    const s = summaries[id]
    const haystack = fold([id, ...Object.values(s?.labels ?? {}), ...Object.values(s?.descriptions ?? {})].join(' '))
    return words.every((w) => haystack.includes(w))
  })
}

export function SearchPanel() {
  const t = useT()
  const lang = useLang()
  const input = useRef<HTMLInputElement>(null)
  const text = useStore((s) => s.searchText)
  const focus = useStore((s) => s.searchFocus)
  const [kind, setKind] = useState<Kind>('all')
  const { favorites, stacked, visited, items, revision, settings } = useStore()
  const query = useDebounced(text.trim(), 350)

  useEffect(() => {
    if (focus) input.current?.focus({ preventScroll: true })
  }, [focus])

  const stackIds = useMemo(() => {
    const now = items.flatMap((i) => (i.kind === 'entity' ? [i.entity] : [])).reverse()
    return [...new Set([...now, ...newestFirst(stacked)])]
  }, [items, stacked])
  const localFavorites = useLocalMatches(useMemo(() => newestFirst(favorites), [favorites]), text)
  const localStack = useLocalMatches(stackIds, text)
  const localNav = useLocalMatches(useMemo(() => newestFirst(visited), [visited]), text)

  const enough = query.length >= 2
  const personal = useLoad(`${query}/${revision}`, async () => (enough ? repository().search(query) : []))
  const remote = useLoad(`${query}/${lang}/${settings.api}`, async () =>
    enough ? (await wikidata.search(query, lang)).map((s) => s.id) : [],
  )

  const propertiesFirst = expectsProperty(items)

  // Each entity shows once, in the first group that has it.
  const seen = new Set<EntityId>()
  const groups = (
    [
      ['favorites', localFavorites], ['stack', localStack], ['nav', localNav],
      ['personal', personal.data ?? []], ['wikidata', remote.data ?? []],
    ] as const
  ).map(([name, ids]) => ({
    name,
    ids: ids.filter((id) => {
      if (seen.has(id) || (kind !== 'all' && isProperty(id) !== (kind === 'properties'))) return false
      seen.add(id)
      return true
    }).sort((a, b) => (propertiesFirst ? Number(isProperty(b)) - Number(isProperty(a)) : 0)),
  })).filter((g) => g.ids.length)
  const loading = text.trim().length >= 2 && (query !== text.trim() || remote.loading)

  return (
    <>
      <div className="panel-top search-top" onKeyDown={(e) => {
        if (e.key !== 'ArrowDown') return
        e.preventDefault()
        document.querySelector<HTMLElement>('.search-results [data-nav]')?.focus()
      }}>
        <div className="search-field">
          <Search aria-hidden />
          <input
            ref={input} type="search" enterKeyHint="search" autoComplete="off" value={text}
            aria-label={t('panel.search')} placeholder={t('search.placeholder')}
            onChange={(e) => useStore.setState({ searchText: e.target.value })}
          />
          {text && (
            <button className="icon-button" aria-label={t('search.clear')} title={t('search.clear')} onClick={() => {
              useStore.setState({ searchText: '' })
              input.current?.focus()
            }}><X /></button>
          )}
        </div>
        <Segments value={kind} onChange={setKind} options={[['all', 'search.all'], ['nodes', 'search.nodes'], ['properties', 'search.properties']]} />
      </div>
      <div className="panel-scroll search-results" onKeyDown={arrowNavigation}>
        {groups.map((g) => (
          <section key={g.name}>
            <h3>{t(`search.group.${g.name}`)}</h3>
            <EntityList key={query} rows={g.ids.map((id) => ({ key: id, id }))} label={t(`search.group.${g.name}`)} />
          </section>
        ))}
        {loading && <p className="muted" role="status">{t('search.loading')}</p>}
        {!loading && remote.error && <p className="notice" data-tone="error">{t('search.failed', remote.error)}</p>}
        {!loading && !remote.error && !groups.length && (
          <p className="muted hint">{text.trim() ? t('search.none', text.trim()) : t('search.start')}</p>
        )}
      </div>
      <div className="panel-foot">
        <button className="button" data-tone="stack" onClick={() => useStore.setState({ sheet: 'create' })}>
          <CirclePlus /><span className="clip">{text.trim() ? t('search.create', text.trim()) : t('search.createEmpty')}</span>
        </button>
      </div>
    </>
  )
}

export function Segments<T extends string>({ value, onChange, options, label }: {
  value: T
  onChange: (v: T) => void
  options: readonly (readonly [T, Key])[]
  label?: string
}) {
  const t = useT()
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([v, key]) => (
        <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{t(key)}</button>
      ))}
    </div>
  )
}
