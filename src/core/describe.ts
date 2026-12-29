import { pickText, type EntityId, type Lang, type Link, type Summary } from './model'

/** What says most comes first; these values speak for themselves, without the name of their property. */
const BARE = ['P31', 'P585', 'P580', 'Rstarttime', 'Ramount']
const rank = (p: EntityId) => (BARE.indexOf(p) + BARE.length + 1) % (BARE.length + 1)
const MOST = 8
const MOST_TARGETS = 4

function selected(links: Link[], skip: EntityId[]): [EntityId, EntityId[]][] {
  const groups = new Map<EntityId, EntityId[]>()
  for (const { p, o } of links) if (!skip.includes(p)) groups.set(p, [...(groups.get(p) ?? []), o])
  return [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)).slice(0, MOST)
}

/** Entities whose names the description needs. */
export const describedBy = (links: Link[], skip: EntityId[] = []): EntityId[] =>
  selected(links, skip).flatMap(([p, o]) => [...(BARE.includes(p) ? [] : [p]), ...o.slice(0, MOST_TARGETS)])

/** "idea · 28 December · participant: Bob, Alice". What has no known name yet is left out. */
export function describeLinks(links: Link[], summaries: Record<EntityId, Summary>, lang: Lang, skip: EntityId[] = []): string {
  const name = (id: EntityId) => pickText(summaries[id]?.labels, lang)
  return selected(links, skip).flatMap(([p, targets]) => {
    const values = targets.slice(0, MOST_TARGETS).flatMap((o) => name(o) ?? [])
    if (!values.length || (!BARE.includes(p) && !name(p))) return []
    const list = values.join(', ') + (targets.length > MOST_TARGETS ? '…' : '')
    return [BARE.includes(p) ? list : `${name(p)}${lang === 'fr' ? ' :' : ':'} ${list}`]
  }).join(' · ')
}

/** The user's own words start the description; the links go on. */
export function joinDescription(own: string, auto: string): string {
  const start = own.trim()
  if (!start || !auto) return start || auto
  return /[.!?…]$/.test(start) ? `${start} ${auto[0].toUpperCase()}${auto.slice(1)}` : `${start} · ${auto}`
}
