import { useState } from 'react'
import { searchPlaces } from '../state/store'
import { useLang, useLoad } from './hooks'

/** Asks OpenStreetMap only on request: the text must not leave the device on each key. */
export function usePlaces(text: string) {
  const lang = useLang()
  const [asked, setAsked] = useState('')
  const name = text.trim()
  const current = name !== '' && asked === name
  const { data, loading, error } = useLoad(`places/${asked}/${lang}`, () => searchPlaces(asked))
  return { ask: () => setAsked(name), name, current, ids: current ? data ?? [] : [], loading: current && loading, error: current ? error : undefined }
}
