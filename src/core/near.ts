import { isProperty, type EntityId, type Triple } from './model'
import { ME, specialNode } from './special'

/** How a result is linked to one of the given entities: directly, or through another one. */
export interface Path {
  from: EntityId
  /** Property of a direct link; absent when one justifies the other. */
  p?: EntityId
  via?: EntityId
}
export interface Near {
  id: EntityId
  /** One path per given entity it is close to. */
  paths: Path[]
  score: number
}
type Link = Triple & { justifications?: EntityId[] }

/** Being of the same nature or gender says little about two things. */
const VAGUE = new Set(['P31', 'P21', 'P279'])

/**
 * Entities close to the given ones, at one link or two. Those close to the most of them come first;
 * then a direct link counts more than a detour, and a rare detour more than one that leads everywhere.
 */
export function nearby(anchors: EntityId[], links: Link[], steps: 1 | 2 = 2): Near[] {
  const around = new Map<EntityId, Map<EntityId, EntityId | undefined>>()
  const join = (a: EntityId, b: EntityId, p?: EntityId) => {
    if (a === b) return
    for (const [x, y] of [[a, b], [b, a]]) {
      const known = around.get(x) ?? new Map<EntityId, EntityId | undefined>()
      // A telling link hides a vague one.
      if (!known.has(y) || (p && VAGUE.has(known.get(y) ?? ''))) known.set(y, p)
      around.set(x, known)
    }
  }
  for (const l of links) {
    join(l.s, l.o, l.p)
    for (const j of l.justifications ?? []) for (const end of [l.s, l.o]) join(j, end)
  }
  const weight = (p?: EntityId) => (p && VAGUE.has(p) ? 0.25 : 1)
  const given = new Set(anchors)
  const found = new Map<EntityId, Near>()
  for (const from of given) {
    const reached = new Map<EntityId, { score: number; best: number; path: Path }>()
    const reach = (id: EntityId, score: number, path: Path) => {
      const now = reached.get(id)
      reached.set(id, { score: (now?.score ?? 0) + score, best: Math.max(now?.best ?? 0, score), path: now && now.best >= score ? now.path : path })
    }
    const first = around.get(from) ?? new Map<EntityId, EntityId | undefined>()
    for (const [id, p] of first) reach(id, 2 * weight(p), { from, p })
    if (steps === 2) {
      for (const [via, p] of first) {
        const next = around.get(via)!
        // Going through another given entity teaches nothing.
        if (given.has(via)) continue
        for (const [id, q] of next) if (id !== from) reach(id, (weight(p) * weight(q)) / Math.log2(1 + next.size), first.has(id) ? { from, p: first.get(id) } : { from, via })
      }
    }
    for (const [id, r] of reached) {
      // Dates and amounts bring things together, but are not what is looked for.
      if (given.has(id) || isProperty(id) || (id !== ME && specialNode(id))) continue
      const near = found.get(id) ?? { id, paths: [], score: 0 }
      near.paths.push(r.path)
      near.score += r.score
      found.set(id, near)
    }
  }
  return [...found.values()].sort((a, b) => b.paths.length - a.paths.length || b.score - a.score || (a.id < b.id ? -1 : 1))
}
