import { useMemo } from 'react'
import { fold, isProperty, type EntityId } from '../core/model'
import { expectsProperty } from '../core/stack'
import { newestFirst, repository, useStore, wikidata } from '../state/store'
import { useDebounced, useLang, useLoad } from './hooks'

export type Kind = 'all' | 'nodes' | 'properties'

/** Matches the labels already in memory, in any language. */
export function useLocalMatches(ids: EntityId[], text: string) {
  const summaries = useStore((s) => s.summaries)
  const words = fold(text).split(/\s+/).filter(Boolean)
  return ids.filter((id) => {
    const s = summaries[id]
    const haystack = fold([id, ...Object.values(s?.labels ?? {}), ...Object.values(s?.descriptions ?? {})].join(' '))
    return words.every((w) => haystack.includes(w))
  })
}

/** Favorites, stack, navigation, personal graph, then Wikidata; most recent first. */
export function useSearch(text: string, kind: Kind, withWikidata = true) {
  const lang = useLang()
  const { favorites, stacked, visited, items, revision, settings } = useStore()
  const query = useDebounced(text.trim(), 350)

  const stackIds = useMemo(() => {
    const now = items.flatMap((i) => (i.kind === 'entity' ? [i.entity] : [])).reverse()
    return [...new Set([...now, ...newestFirst(stacked)])]
  }, [items, stacked])
  const localFavorites = useLocalMatches(useMemo(() => newestFirst(favorites), [favorites]), text)
  const localStack = useLocalMatches(stackIds, text)
  const localNav = useLocalMatches(useMemo(() => newestFirst(visited), [visited]), text)

  const enough = query.length >= 2
  const personal = useLoad(`${query}/${revision}`, async () => (enough ? repository().search(query) : []))
  const remote = useLoad(`${query}/${lang}/${settings.api}/${withWikidata}`, async () =>
    enough && withWikidata ? (await wikidata.search(query, lang)).map((s) => s.id) : [],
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
  return { groups, loading, error: remote.error, query }
}
