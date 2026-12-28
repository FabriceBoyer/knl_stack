import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Entity, EntityId, Summary, Triple } from './model'

interface CacheSchema extends DBSchema {
  entities: { key: EntityId; value: Entity }
  summaries: { key: EntityId; value: Summary }
  searches: { key: string; value: EntityId[] }
  linkers: { key: string; value: Triple[] }
}
type Store = 'entities' | 'summaries' | 'searches' | 'linkers'

/**
 * Persistent cache of everything read from Wikidata. Nothing expires by itself:
 * the user refreshes an entity or clears the cache explicitly.
 * Falls back to memory when IndexedDB is unavailable (private browsing).
 */
export class WikidataCache {
  private db: Promise<IDBPDatabase<CacheSchema> | null>
  private memory = new Map<string, unknown>()

  constructor() {
    this.db =
      typeof indexedDB === 'undefined'
        ? Promise.resolve(null)
        : openDB<CacheSchema>('knl-wikidata', 1, {
            upgrade(db) {
              for (const s of ['entities', 'summaries', 'searches', 'linkers'] as const) db.createObjectStore(s)
            },
          }).catch(() => null)
  }

  async get<S extends Store>(store: S, key: string): Promise<CacheSchema[S]['value'] | undefined> {
    const hit = this.memory.get(`${store}/${key}`)
    if (hit) return hit as CacheSchema[S]['value']
    const value = await (await this.db)?.get(store, key).catch(() => undefined)
    if (value) this.memory.set(`${store}/${key}`, value)
    return value
  }

  async put<S extends Store>(store: S, key: string, value: CacheSchema[S]['value']): Promise<void> {
    this.memory.set(`${store}/${key}`, value)
    // A full disk must not break browsing: the memory copy is enough for this session.
    await (await this.db)?.put(store, value, key).catch(() => undefined)
  }

  async forget(id: EntityId): Promise<void> {
    const db = await this.db
    for (const store of ['entities', 'summaries', 'linkers'] as const) {
      for (const key of store === 'linkers' ? [`${id}/50`, `${id}/500`] : [id]) {
        this.memory.delete(`${store}/${key}`)
        await db?.delete(store, key)
      }
    }
  }

  async clear(): Promise<void> {
    this.memory.clear()
    const db = await this.db
    await Promise.all((['entities', 'summaries', 'searches', 'linkers'] as const).map((s) => db?.clear(s)))
  }

  async count(): Promise<number> {
    return (await (await this.db)?.count('summaries')) ?? 0
  }
}
