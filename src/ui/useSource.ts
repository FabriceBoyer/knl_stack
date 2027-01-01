import { useState } from 'react'
import type { Scanned, SourceId } from '../core/sources'
import { searchSource } from '../state/store'
import { useLang, useLoad } from './hooks'

/** Asks another source only on request: the text must not leave the device on each key. */
export function useSource(text: string, scanned: Scanned | null = null) {
  const lang = useLang()
  const [asked, setAsked] = useState<Scanned>(scanned ?? { source: 'osm', text: '' })
  const [seen, setSeen] = useState(scanned)
  if (scanned && scanned !== seen) {
    setSeen(scanned)
    setAsked(scanned)
  }
  const name = text.trim()
  const source = name !== '' && asked.text === name ? asked.source : undefined
  const { data, loading, error } = useLoad(`source/${asked.source}/${asked.text}/${lang}`, () => searchSource(asked.source, asked.text))
  return {
    name, source,
    ask: (from: SourceId) => setAsked({ source: from, text: name }),
    ids: source ? data ?? [] : [], loading: !!source && loading, error: source ? error : undefined,
  }
}
