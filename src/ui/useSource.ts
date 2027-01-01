import { useState } from 'react'
import type { SourceId } from '../core/sources'
import { searchSource } from '../state/store'
import { useLang, useLoad } from './hooks'

/** Asks another source only on request: the text must not leave the device on each key. */
export function useSource(text: string) {
  const lang = useLang()
  const [asked, setAsked] = useState<{ source: SourceId; text: string }>({ source: 'osm', text: '' })
  const name = text.trim()
  const source = name !== '' && asked.text === name ? asked.source : undefined
  const { data, loading, error } = useLoad(`source/${asked.source}/${asked.text}/${lang}`, () => searchSource(asked.source, asked.text))
  return {
    name, source,
    ask: (from: SourceId) => setAsked({ source: from, text: name }),
    ids: source ? data ?? [] : [], loading: !!source && loading, error: source ? error : undefined,
  }
}
