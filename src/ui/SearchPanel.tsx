import { CirclePlus, Search, X } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Key } from '../i18n'
import { useStore } from '../state/store'
import { EntityList } from './Entity'
import { arrowNavigation, useT } from './hooks'
import { NearSearch } from './NearSearch'
import { useSearch, type Kind } from './useSearch'

export function SearchPanel() {
  const mode = useStore((s) => s.searchMode)
  return (
    <>
      <div className="search-mode"><Segments value={mode} onChange={(searchMode) => useStore.setState({ searchMode })} options={[['text', 'search.byText'], ['near', 'search.byNear']]} /></div>
      {mode === 'near' ? <NearSearch /> : <TextSearch />}
    </>
  )
}

function TextSearch() {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const text = useStore((s) => s.searchText)
  const focus = useStore((s) => s.searchFocus)
  const [kind, setKind] = useState<Kind>('all')
  const { groups, loading, error, query } = useSearch(text, kind)

  useEffect(() => {
    if (focus) input.current?.focus({ preventScroll: true })
  }, [focus])

  return (
    <>
      <div className="panel-top search-top" onKeyDown={(e) => {
        if (e.key !== 'ArrowDown') return
        e.preventDefault()
        document.querySelector<HTMLElement>('.search-results [data-nav]')?.focus()
      }}>
        <SearchField ref={input} value={text} onChange={(searchText) => useStore.setState({ searchText })} label={t('panel.search')} placeholder={t('search.placeholder')} />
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
        {!loading && error && <p className="notice" data-tone="error">{t('search.failed', error)}</p>}
        {!loading && !error && !groups.length && (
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

export function SearchField({ ref, value, onChange, label, placeholder }: {
  ref?: RefObject<HTMLInputElement | null>
  value: string
  onChange: (text: string) => void
  label: string
  placeholder: string
}) {
  const t = useT()
  const own = useRef<HTMLInputElement>(null)
  const input = ref ?? own
  return (
    <div className="search-field">
      <Search aria-hidden />
      <input ref={input} type="search" enterKeyHint="search" autoComplete="off" value={value} aria-label={label} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)} />
      {value && (
        <button className="icon-button" aria-label={t('search.clear')} title={t('search.clear')} onClick={() => {
          onChange('')
          input.current?.focus()
        }}><X /></button>
      )}
    </div>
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
