import { origin, OtherSources, type Scanned, type SourceId } from '../core/sources'
import type { Mark } from '../core/text'
import { create } from 'zustand'
import { WikidataCache } from '../core/cache'
import {
  fold, isEntityId, isPersonal, labelOf, newEntityId, newItemId,
  type Entity, type EntityId, type Statement, type Summary,
} from '../core/model'
import { buildChanges, checkStack, type Check } from '../core/plan'
import { invert, toUpdate, type ChangeSet, type Quad } from '../core/rdf'
import { APPOINTMENT, DATE_LINKS, splitDates } from '../core/calendar'
import { Repository, type Dated } from '../core/repository'
import { httpClient, normalizeServerUrl } from '../core/sparql'
import type { NodeText, OpName, StackItem } from '../core/stack'
import { dateNode, dateTimeNode, me, ME, placeNode, toDateInput, toDateTimeInput, type SpecialNode } from '../core/special'
import { fillSlot, instantiate, renew, repeatSlot, slotOf, VOCABULARY, type Template } from '../core/templates'
import { CachedWikidata } from '../core/wikidata'
import { translator } from '../i18n'
import { applyAppearance, loadSettings, resolveLang, storeSettings, VIEWS, type Settings, type View } from './settings'

export const PANELS = ['search', 'selection', 'stack', 'history', 'views', 'docs', 'settings'] as const
export type PanelId = (typeof PANELS)[number]
export type HistoryTab = 'favorites' | 'nav' | 'stack' | 'applied'
export type SheetId = 'palette' | 'create' | 'edit' | 'templates' | 'slots' | 'value' | 'saveTemplate' | 'import' | 'server' | 'scan'

/** One undoable step. `changes` is set when the stack was applied to the graph. */
interface Edit {
  before: StackItem[]
  after: StackItem[]
  changes?: ChangeSet
  /** Successive edits with the same tag, such as typing a name, count as one. */
  tag?: string
}
interface Toast {
  text: string
  undo?: boolean
  key: number
}

/** A reminder on screen. */
interface Alert {
  key: string
  node: EntityId
  label: string
  text: string
}

/** An entity chosen outside the stack, with its text when it is new. */
export interface Picked {
  entity: EntityId
  draft?: NodeText
}
export type Role = 's' | 'p' | 'o'
/** The text being turned into a stack; it stays on this device. */
interface Notes {
  text: string
  marks: Mark[]
  link: Partial<Record<Role, Picked>>
}
const NOTES = 'knl-text'
function loadNotes(): Notes {
  const empty: Notes = { text: '', marks: [], link: {} }
  try {
    const saved = JSON.parse(localStorage.getItem(NOTES) ?? '{}') as Partial<Notes>
    return typeof saved.text === 'string' && Array.isArray(saved.marks) ? { ...empty, ...saved } : empty
  } catch {
    return empty
  }
}

interface State {
  settings: Settings
  status: 'connecting' | 'online' | 'offline'
  statusError: string
  /** Increases when the personal graph changes, so that open views reload their links. */
  revision: number
  summaries: Record<EntityId, Summary>

  favorites: Dated
  visited: Dated
  stacked: Dated
  recentActions: string[]
  templates: Template[]

  panel: PanelId
  /** Increases on each explicit request to show a panel, as opposed to a swipe. */
  panelRequest: number
  historyTab: HistoryTab
  /** Person on the people view; null for the list. */
  person: EntityId | null
  sheet: SheetId | null
  /** Slot to focus when the completion sheet opens. */
  slotFocus: string | null
  toast: Toast | null
  alerts: Alert[]
  searchText: string
  searchMode: 'text' | 'near'
  /** The graph and Wikidata, or another source asked on request. */
  searchSource: 'main' | SourceId
  /** The last code read by the camera, searched without another tap. */
  scanned: Scanned | null
  /** Entities to search around. */
  anchors: EntityId[]
  notes: Notes
  /** Increases when the search field must take the focus. */
  searchFocus: number

  /** Visited selections of this session, like the back/forward list of a browser. */
  trail: EntityId[]
  position: number

  items: StackItem[]
  past: Edit[]
  future: Edit[]
  removed: StackItem[][]
  check: Check | null
  checkError: string
  busy: 'checking' | 'applying' | null
}

export const useStore = create<State>()(() => ({
  settings: loadSettings(),
  status: 'connecting',
  statusError: '',
  revision: 0,
  summaries: {},
  favorites: new Map(),
  visited: new Map(),
  stacked: new Map(),
  recentActions: [],
  templates: [],
  panel: 'search',
  panelRequest: 0,
  historyTab: 'favorites',
  person: ME,
  sheet: null,
  slotFocus: null,
  toast: null,
  alerts: [],
  searchText: '',
  searchMode: 'text',
  searchSource: 'main',
  scanned: null,
  anchors: [],
  notes: loadNotes(),
  searchFocus: 0,
  trail: [],
  position: -1,
  items: [],
  past: [],
  future: [],
  removed: [],
  check: null,
  checkError: '',
  busy: null,
}))
const get = useStore.getState
const set = useStore.setState

/* ---------- Services ---------- */
export const wikidata = new CachedWikidata(() => get().settings, new WikidataCache(), (seconds) => notify(t('status.paused', seconds)))
let repo = new Repository(httpClient(get().settings.server))
export const repository = () => repo

export const lang = () => resolveLang(get().settings)
const t: ReturnType<typeof translator> = (key, ...params) => translator(lang())(key, ...params)
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const currentSelection = (s: State = get()): EntityId | undefined => s.trail[s.position]
export const currentLabel = (id: EntityId) => labelOf(get().summaries[id], id, lang())

export const closeSheet = () => set({ sheet: null })
export const notify = (text: string, undo = false) => set({ toast: { text, undo, key: Date.now() } })
export const newestFirst = (dated: Dated): EntityId[] =>
  [...dated].sort((a, b) => Date.parse(b[1]) - Date.parse(a[1])).map(([id]) => id)

/* ---------- Labels, loaded in batches ---------- */
const requested = new Set<EntityId>()
let queue: EntityId[] = []

const rememberSummaries = (list: Summary[]) =>
  set((s) => ({ summaries: { ...s.summaries, ...Object.fromEntries(list.map((x) => [x.id, x])) } }))

export function needSummary(id: EntityId) {
  if (requested.has(id) || !isEntityId(id)) return
  requested.add(id)
  queue.push(id)
  if (queue.length === 1) queueMicrotask(flushSummaries)
}
async function flushSummaries() {
  const ids = queue
  queue = []
  const personal = ids.filter(isPersonal)
  const remote = ids.filter((id) => !isPersonal(id))
  const load = async (list: EntityId[], from: (ids: EntityId[]) => Promise<Summary[]>) => {
    if (!list.length) return
    try {
      rememberSummaries(await from(list))
    } catch {
      // Allow another try the next time the entity is displayed.
      for (const id of list) requested.delete(id)
    }
  }
  await Promise.all([
    load(personal, (l) => repo.summaries(l, true)),
    // Offline, the copies kept in the personal graph still give readable names.
    load(remote, (l) => wikidata.summaries(l).catch(() => repo.summaries(l))),
  ])
}
export function rememberDrafts(items: StackItem[]) {
  const drafts = items.flatMap((i) => {
    if (i.kind !== 'entity' || !i.draft) return []
    const { label, description, lang, labels, descriptions, auto, file, place } = i.draft
    return [{ id: i.entity, auto, file, place, labels: labels ?? { [lang]: label }, descriptions: descriptions ?? (description ? { [lang]: description } : {}) }]
  })
  if (drafts.length) {
    drafts.forEach((d) => requested.add(d.id))
    rememberSummaries(drafts)
  }
}

export async function loadEntity(id: EntityId): Promise<Entity | undefined> {
  if (!isPersonal(id)) {
    const entity = await wikidata.entity(id)
    // The details bring the name along, even when the separate request for names failed.
    if (entity && !get().summaries[id]) rememberSummaries([{ id, labels: entity.labels, descriptions: entity.descriptions }])
    return entity
  }
  const summary = get().summaries[id] ?? (await repo.summaries([id], true))[0]
  return summary && { ...summary, aliases: {}, claims: [] }
}

/* ---------- Connection and synchronised state ---------- */
let loaded = false
let savedStack = '[]'
let saveTimer: ReturnType<typeof setTimeout> | undefined

function offline(e: unknown) {
  set({ status: 'offline', statusError: messageOf(e) })
}
const CONNECTED = 'knl-connected'
let explained = false
/** Someone who never reached a server needs one: explained once. For the others, the banner is enough. */
function explainServer() {
  if (explained || localStorage.getItem(CONNECTED) || get().sheet) return
  explained = true
  set({ sheet: 'server' })
}

export function parseItems(json: string | undefined): StackItem[] {
  try {
    const list = JSON.parse(json ?? '[]')
    return Array.isArray(list) ? list.filter((i) => i && typeof i.id === 'string' && typeof i.kind === 'string') : []
  } catch {
    return []
  }
}

function parseTemplates(saved: Record<string, string>): Template[] {
  return Object.entries(saved).flatMap(([id, json]) => {
    try {
      const { name, items } = JSON.parse(json)
      return name && typeof name === 'object' && Array.isArray(items) ? [{ id, name, items }] : []
    } catch {
      return []
    }
  })
}

/** Reads favorites, histories and the stack. Local unsaved edits always win over the remote stack. */
export async function sync(): Promise<void> {
  const used = repo
  try {
    const state = await used.appState()
    if (used !== repo) return // The server changed meanwhile.
    const remote = parseItems(state.docs.stack)
    const remoteJson = JSON.stringify(remote)
    const local = get().items
    const dirty = JSON.stringify(local) !== savedStack
    let recentActions = get().recentActions
    if (!loaded) {
      try {
        const list = JSON.parse(state.docs.actions ?? '[]')
        if (Array.isArray(list) && !recentActions.length) recentActions = list
      } catch { /* unreadable: start afresh */ }
    }
    localStorage.setItem(CONNECTED, 'true')
    set({ status: 'online', statusError: '', favorites: state.favorites, visited: state.visited, stacked: state.stacked, recentActions, templates: parseTemplates(state.templates) })
    if (!loaded) {
      // Previous/next go on from the shared history, whatever the device.
      const { trail } = get()
      const before = newestFirst(state.visited).reverse().filter((id) => !trail.includes(id)).slice(-50)
      set((s) => ({ trail: [...before, ...trail], position: trail.length ? before.length + s.position : before.length - 1 }))
    }
    if (!loaded && dirty && remoteJson !== '[]') {
      // Work prepared before the first connection goes on top of the saved stack.
      const known = new Set(local.map((i) => i.id))
      loaded = true
      replaceItems([...remote.filter((i) => !known.has(i.id)), ...local])
    } else if (!dirty && remoteJson !== savedStack) {
      savedStack = remoteJson
      set({ items: remote, past: [], future: [], removed: [] })
      rememberDrafts(remote)
    }
    loaded = true
    if (JSON.stringify(get().items) !== savedStack) scheduleSave()
    void runCheck()
  } catch (e) {
    if (used !== repo) return
    offline(e)
    explainServer()
  }
}

function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void saveStack(), 300)
}
export async function saveStack() {
  clearTimeout(saveTimer)
  if (!loaded) return
  const json = JSON.stringify(get().items)
  if (json === savedStack) return
  const previous = savedStack
  savedStack = json
  try {
    await repo.saveDoc('stack', json)
  } catch (e) {
    savedStack = previous
    offline(e)
  }
}

export function updateSettings(patch: Partial<Settings>) {
  const settings = { ...get().settings, ...patch }
  const serverChanged = normalizeServerUrl(settings.server) !== normalizeServerUrl(get().settings.server)
  storeSettings(settings)
  applyAppearance(settings)
  set({ settings })
  if (serverChanged) {
    // Another server is another graph: nothing from the previous one must leak into it.
    clearTimeout(saveTimer)
    repo = new Repository(httpClient(settings.server))
    loaded = false
    savedStack = '[]'
    requested.clear()
    offered.clear()
    written.clear()
    set({
      status: 'connecting', items: [], past: [], future: [], removed: [], check: null, summaries: {},
      favorites: new Map(), visited: new Map(), stacked: new Map(), templates: [], trail: [], position: -1, person: ME, alerts: [], revision: get().revision + 1,
    })
    void sync()
  }
}
export async function reconnect() {
  set({ status: 'connecting' })
  await sync()
  if (get().status === 'online') set({ revision: get().revision + 1 })
}

/** Uses this server from now on, or tries it again. */
export async function connectTo(address: string) {
  const server = address.trim()
  const same = normalizeServerUrl(server) === normalizeServerUrl(get().settings.server)
  updateSettings({ server })
  if (same) await reconnect()
}

/* ---------- Navigation ---------- */
const hashFor = (panel: PanelId) => {
  const id = currentSelection()
  const { person, settings: { view } } = get()
  if (panel === 'views') return `#/views/${view}${view !== 'people' || person === ME ? '' : `/${person ?? 'all'}`}`
  return panel === 'selection' && id ? `#/selection/${id}` : `#/${panel}`
}
export function show(panel: PanelId, options: { tab?: HistoryTab; view?: View; person?: EntityId | null; replace?: boolean } = {}) {
  if (options.view && options.view !== get().settings.view) updateSettings({ view: options.view })
  set((s) => ({ panel, panelRequest: s.panelRequest + 1, historyTab: options.tab ?? s.historyTab, person: options.person === undefined ? s.person : options.person, sheet: null }))
  const hash = hashFor(panel)
  if (hash === location.hash) return
  if (options.replace) history.replaceState(null, '', hash)
  else history.pushState(null, '', hash)
}
/** The user swiped to another panel: follow without adding a browser history entry. */
export function settleOn(panel: PanelId) {
  if (panel === get().panel) return
  set({ panel })
  history.replaceState(null, '', hashFor(panel))
}
export function neighbour(offset: 1 | -1, from: PanelId = get().panel): PanelId {
  return PANELS[(PANELS.indexOf(from) + offset + PANELS.length) % PANELS.length]
}
export function focusSearch(text?: string) {
  show('search')
  set((s) => ({ searchFocus: s.searchFocus + 1, searchMode: 'text', searchText: text ?? s.searchText }))
}

export function searchScanned(scanned: Scanned) {
  set({ scanned, searchMode: 'text', searchSource: scanned.source, searchText: scanned.text })
  show('search')
}

export const setAnchors = (anchors: EntityId[]) => set({ anchors })
/** Searches around one more entity. */
export function searchNear(id: EntityId) {
  set((s) => ({ searchMode: 'near', anchors: [...new Set([...s.anchors, id])] }))
  show('search')
}

function recordVisit(id: EntityId) {
  const at = new Date().toISOString()
  set((s) => ({ visited: new Map(s.visited).set(id, at) }))
  // Drafts are not in the graph yet; their history starts once they are created.
  // Something seen in a search of another day may have no node at all.
  if (!isDraft(id) && !(origin(id) && !get().summaries[id])) repo.touch(id, 'lastVisited', at).catch(offline)
}
export function select(id: EntityId) {
  set((s) => {
    if (currentSelection(s) === id) return s
    const trail = [...s.trail.slice(0, s.position + 1), id]
    return { trail, position: trail.length - 1 }
  })
  recordVisit(id)
  show('selection')
}
export function stepSelection(offset: 1 | -1) {
  const { position, trail } = get()
  if (!trail[position + offset]) return
  set({ position: position + offset })
  recordVisit(trail[position + offset])
  show('selection')
}
/** Applies the address bar: first load, browser and Android back button. */
export function followHash() {
  const [, panel, id, who] = location.hash.split('/')
  // The calendar and the journal used to be panels: their old addresses still work.
  const view = VIEWS.find((v) => v === (panel === 'views' ? id : panel))
  if (view) {
    if (view !== get().settings.view) updateSettings({ view })
    set((s) => ({ panel: 'views', panelRequest: s.panelRequest + 1, sheet: null, person: view !== 'people' ? s.person : who === 'all' ? null : who && isEntityId(who) ? who : ME }))
    return
  }
  if (id && isEntityId(id) && id !== currentSelection()) {
    const { trail, position } = get()
    const near = [position - 1, position + 1].find((i) => trail[i] === id)
    if (near !== undefined) set({ position: near })
    else set({ trail: [...trail.slice(0, position + 1), id], position: position + 1 })
  }
  const target = PANELS.find((p) => p === panel) ?? 'search'
  set((s) => ({ panel: target, panelRequest: s.panelRequest + 1, sheet: null }))
}

/* ---------- Stack ---------- */
/** Things found in other sources: not in the graph, and maybe never, but ready to be used. */
const offered = new Map<EntityId, NodeText>()
const written = new Set<EntityId>()
const offeredItems = (): StackItem[] => [...offered].filter(([id]) => !written.has(id)).map(([entity, draft]) => ({ id: entity, kind: 'entity', entity, draft }))
const others = new OtherSources(() => get().settings.sparql)
export async function searchSource(source: SourceId, text: string): Promise<EntityId[]> {
  const found = await others.search(source, text, lang())
  // What was used before keeps the node and the name it has in the graph, even if Wikidata has it too.
  if (found.length) for (const s of await repo.summaries(found.map((f) => f.entity)).catch(() => [] as Summary[])) written.add(s.id)
  for (const f of found) if (!f.same) offered.set(f.entity, f.draft)
  rememberDrafts(offeredItems())
  return [...new Set(found.map((f) => (f.same && !written.has(f.entity) ? f.same : f.entity)))]
}

export const isDraft = (id: EntityId) => draftOf(id) !== undefined
export function draftOf(id: EntityId): NodeText | undefined {
  for (const i of get().items) if (i.kind === 'entity' && i.entity === id && i.draft) return i.draft
  return written.has(id) ? undefined : offered.get(id)
}

let checkRun = 0
let checkTimer: ReturnType<typeof setTimeout> | undefined
async function runCheck() {
  clearTimeout(checkTimer)
  const run = ++checkRun
  const { items } = get()
  if (!items.length) return set({ check: null, checkError: '', busy: null })
  set({ busy: 'checking' })
  try {
    const check = await checkStack(items, repo, wikidata)
    if (run === checkRun) set({ check, checkError: '', busy: null })
  } catch (e) {
    if (run === checkRun) set({ check: null, checkError: messageOf(e), busy: null })
  }
}

/** Puts the deletion of nodes in the stack, for review: nothing is written yet. */
export function deleteNodes(ids: EntityId[]) {
  const deleted = new Set(get().items.flatMap((i, at, all) => (i.kind === 'op' && i.op === 'deleteNode' && all[at - 1]?.kind === 'entity' ? [(all[at - 1] as StackItem & { kind: 'entity' }).entity] : [])))
  replaceItems([...get().items, ...ids.filter((id) => !deleted.has(id)).flatMap((entity): StackItem[] => [
    { id: newItemId(), kind: 'entity', entity }, { id: newItemId(), kind: 'op', op: 'deleteNode' },
  ])])
  show('stack')
}

/** Sets the stack without touching undo, saves it and checks it again. */
function setItems(items: StackItem[], extra: Partial<State> = {}, typing = false) {
  set({ items, check: null, ...extra })
  scheduleSave()
  if (!typing) return void runCheck()
  checkRun++
  clearTimeout(checkTimer)
  set({ busy: 'checking' })
  checkTimer = setTimeout(() => void runCheck(), 350)
}
/** While a stack is being written, editing it would desynchronise the graph and the undo list. */
const locked = () => get().busy === 'applying'

export function replaceItems(after: StackItem[], extra: Partial<State> = {}, tag?: string) {
  if (locked()) return
  const { items, past } = get()
  const last = past.at(-1)
  const merge = tag !== undefined && last?.tag === tag
  const edit: Edit = { before: merge ? last.before : items, after, tag }
  setItems(after, { past: [...(merge ? past.slice(0, -1) : past), edit].slice(-100), future: [], ...extra }, tag !== undefined)
}

export function pushItems(...added: StackItem[]) {
  const at = new Date().toISOString()
  const ids = added.flatMap((i) => (i.kind === 'entity' ? [i.entity] : []))
  replaceItems([...get().items, ...added])
  if (!ids.length) return
  set((s) => ({ stacked: new Map([...s.stacked, ...ids.map((id) => [id, at] as const)]) }))
  for (const id of ids) if (!isDraft(id)) repo.touch(id, 'lastStacked', at).catch(offline)
}
export function pushEntity(id: EntityId) {
  pushItems({ id: newItemId(), kind: 'entity', entity: id, draft: draftOf(id) })
  notify(t('stack.pushed', currentLabel(id)), true)
}
/* From a text: the stack is prepared without leaving it. */
export function saveNotes(patch: Partial<Notes>) {
  const notes = { ...get().notes, ...patch }
  set({ notes })
  try {
    localStorage.setItem(NOTES, JSON.stringify(notes))
  } catch {
    // Private browsing or a full storage: the text is only kept until the page closes.
  }
}
const itemFor = ({ entity, draft }: Picked): StackItem => ({ id: newItemId(), kind: 'entity', entity, draft: draftOf(entity) ?? draft })
export function pushAll(list: Picked[]) {
  if (locked()) return
  const items = list.map(itemFor)
  rememberDrafts(items)
  pushItems(...items)
  notify(t('stack.pushed', list.map((p) => currentLabel(p.entity)).join(', ')), true)
}
/** Adds a whole link, and keeps its subject: the next one is often about it too. */
export function pushLink(s: Picked, p: Picked, o: Picked) {
  if (locked()) return
  const items = [s, p, o].map(itemFor)
  rememberDrafts(items)
  pushItems(...items, { id: newItemId(), kind: 'op', op: 'addLink' })
  saveNotes({ link: { s } })
  notify(t('stack.pushed', [s, p, o].map((x) => currentLabel(x.entity)).join(' → ')), true)
}
export function pushStatement(statement: Statement) {
  pushItems({ id: newItemId(), kind: 'statement', statement })
  notify(t('stack.pushed', t('stack.link')), true)
}
export function pushOp(op: OpName) {
  pushItems({ id: newItemId(), kind: 'op', op })
}
export function pushNew(kind: 'node' | 'property', draft: NodeText) {
  const item: StackItem = { id: newItemId(), kind: 'entity', entity: newEntityId(kind), draft }
  rememberDrafts([item])
  pushItems(item)
}
export function pushEdit(entity: EntityId, text: NodeText) {
  pushItems({ id: newItemId(), kind: 'entity', entity }, { id: newItemId(), kind: 'op', op: 'editNode', text })
}
/* ---------- Special nodes, templates and slots ---------- */
/** Special nodes that exist already are used as they are, with the name the user may have given them. */
async function settle(items: StackItem[]): Promise<StackItem[]> {
  const ids = items.flatMap((i) => (i.kind === 'entity' && i.draft ? [i.entity] : []))
  // Offline, keep the drafts: they are checked again when the stack is applied.
  const known = new Set((await repo.summaries(ids).catch(() => [] as Summary[])).map((s) => s.id))
  return items.map((i) => (i.kind === 'entity' && known.has(i.entity) ? { ...i, draft: undefined } : i))
}
export async function settledNode(node: SpecialNode): Promise<{ entity: EntityId; draft?: NodeText }> {
  const [item] = await settle([{ id: '', kind: 'entity', entity: node.id, draft: node.text }])
  const { entity, draft } = item as StackItem & { kind: 'entity' }
  return { entity, draft }
}
export async function pushSpecial(node: SpecialNode | undefined) {
  if (!node) return
  const item: StackItem = { id: newItemId(), kind: 'entity', ...(await settledNode(node)) }
  rememberDrafts([item])
  pushItems(item)
  notify(t('stack.pushed', currentLabel(node.id)), true)
}
export const pushMe = () => pushSpecial(me())
export const pushToday = () => pushSpecial(dateNode(toDateInput(new Date())))
export const pushNow = () => pushSpecial(dateTimeNode(toDateTimeInput(new Date())))

/** Asks the browser for the position; explains why when it is refused. */
export async function herePlace(): Promise<SpecialNode | undefined> {
  if (!navigator.geolocation || !isSecureContext) {
    notify(t('place.insecure'))
    return undefined
  }
  notify(t('place.searching'))
  try {
    const { coords } = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }))
    set({ toast: null })
    return placeNode(coords.latitude, coords.longitude)
  } catch (e) {
    notify(t((e as GeolocationPositionError).code === 1 ? 'place.denied' : 'place.unavailable'))
    return undefined
  }
}
export const pushHere = async () => pushSpecial(await herePlace())

/** `at` is the moment given to the date fields that fill themselves. */
/** `values` fills slots in advance with existing nodes, by slot key. */
export async function applyTemplate(template: Template, at = new Date(), values: Record<string, EntityId> = {}) {
  let added = await settle(instantiate(template, lang(), at))
  for (const [name, entity] of Object.entries(values)) {
    const key = added.map((i) => slotOf(i)?.key).find((k) => k?.endsWith(`/${name}`))
    if (key) added = fillSlot(added, key, { entity })
  }
  rememberDrafts(added)
  replaceItems([...get().items, ...added])
  show('stack')
  if (added.some((i) => i.kind === 'slot' || (i.kind === 'entity' && i.slot))) openSlots()
}
/** Adds sentences prepared elsewhere, such as from a document, and opens the form to check them. */
export async function pushPrepared(items: StackItem[]) {
  const added = await settle(items)
  rememberDrafts(added)
  replaceItems([...get().items, ...added])
  show('stack')
  openSlots()
}
export const openSlots = (key: string | null = null) => set({ sheet: 'slots', slotFocus: key })

/** Fills or empties a slot of the current stack. A `tag` groups keystrokes into one undo step. */
export function fill(key: string, node?: { entity: EntityId; draft?: NodeText }, tag?: string) {
  const items = fillSlot(get().items, key, node)
  rememberDrafts(items)
  replaceItems(items, {}, tag)
  if (node && !node.draft) {
    const at = new Date().toISOString()
    set((s) => ({ stacked: new Map(s.stacked).set(node.entity, at) }))
    repo.touch(node.entity, 'lastStacked', at).catch(offline)
  }
}
export function addValue(key: string) {
  const items = repeatSlot(get().items, key)
  if (items) replaceItems(items)
}

/** Puts an applied stack back on top of the current one. */
export async function restack(items: StackItem[]) {
  const ids = [...new Set(items.flatMap((i) => (i.kind === 'entity' && i.draft ? [i.entity] : [])))]
  let known: Set<EntityId>
  try {
    known = new Set((await repo.summaries(ids)).map((s) => s.id))
  } catch (e) {
    return notify(t('stack.failed', messageOf(e)))
  }
  const added = renew(items, (id) => known.has(id))
  rememberDrafts(added)
  replaceItems([...get().items, ...added])
  show('stack')
  if (added.some(slotOf)) openSlots()
}
export async function forgetApplied(id: string) {
  try {
    await repo.forgetApplied(id)
    set((s) => ({ revision: s.revision + 1 }))
  } catch (e) {
    notify(t('stack.failed', messageOf(e)))
  }
}

/** Prepares the separation of day and time for appointments made before it existed. */
export async function stackSplitDates() {
  try {
    // By groups, to keep the stack readable; the calendar offers the rest afterwards.
    const items = splitDates((await repo.dateTimeStatements(APPOINTMENT, DATE_LINKS)).slice(0, 20))
    const added = await settle(items)
    rememberDrafts(added)
    replaceItems([...get().items, ...added])
    show('stack')
  } catch (e) {
    notify(t('stack.failed', messageOf(e)))
  }
}

export async function saveTemplate(name: string, items: StackItem[]) {
  const { templates } = get()
  // Same name: replace, rather than keep two that cannot be told apart.
  const id = templates.find((x) => Object.values(x.name).some((n) => fold(n) === fold(name)))?.id ?? newItemId()
  const template: Template = { id, name: { [lang()]: name }, items }
  try {
    await repo.saveTemplate(id, JSON.stringify({ name: template.name, items }))
    set((s) => ({ templates: [...s.templates.filter((x) => x.id !== id), template] }))
    notify(t('template.saved', name))
  } catch (e) {
    notify(t('stack.failed', messageOf(e)))
  }
}
export async function deleteTemplate(id: string) {
  try {
    await repo.deleteTemplate(id)
    set((s) => ({ templates: s.templates.filter((x) => x.id !== id) }))
  } catch (e) {
    notify(t('stack.failed', messageOf(e)))
  }
}

export async function forgetFromHistory(id: EntityId, which: 'lastVisited' | 'lastStacked') {
  try {
    await repo.forgetHistory(id, [which])
  } catch (e) {
    return notify(t('stack.failed', messageOf(e)))
  }
  set((s) => {
    if (which === 'lastStacked') {
      const stacked = new Map(s.stacked)
      stacked.delete(id)
      return { stacked }
    }
    const visited = new Map(s.visited)
    visited.delete(id)
    // Previous/next must not lead back to it either; the node on screen stays.
    const keep = s.trail.map((x, i) => x !== id || i === s.position)
    return {
      visited, trail: s.trail.filter((_, i) => keep[i]),
      position: s.position - keep.slice(0, Math.max(s.position, 0)).filter((k) => !k).length,
    }
  })
}

/** Puts a copy on top of the stack, where the next operation takes it. */
export function duplicateItem(item: StackItem) {
  if (locked()) return
  replaceItems([...get().items, { ...item, id: newItemId() }])
  notify(t('stack.duplicated'), true)
}
export function removeItem(id: string) {
  const { items, removed } = get()
  const item = items.find((i) => i.id === id)
  if (item) replaceItems(items.filter((i) => i !== item), { removed: [...removed, [item]] })
}
export function clearStack() {
  const { items, removed } = get()
  if (!items.length) return
  replaceItems([], { removed: [...removed, items] })
  notify(t('stack.cleared'), true)
}
export function restoreLast() {
  const { items, removed } = get()
  const group = removed.at(-1)
  if (!group) return
  // Undo may already have brought some of them back.
  const present = new Set(items.map((i) => i.id))
  const back = group.filter((i) => !present.has(i.id))
  if (back.length) replaceItems([...items, ...back], { removed: removed.slice(0, -1) })
  else set({ removed: removed.slice(0, -1) })
}

const personalNodes = (quads: Quad[]) =>
  quads.flatMap((q) => (/rdf:type|#type>$/.test(q.p) ? (q.s.match(/^<urn:knl:entity:(\w+)>$/)?.[1] ?? []) : []))

/** The graph was written: labels, links and favorites may all have changed. */
async function afterWrite(changes: ChangeSet) {
  for (const id of personalNodes(changes.remove)) written.delete(id)
  for (const id of personalNodes(changes.insert)) written.add(id)
  const ids = [...changes.insert, ...changes.remove].flatMap((q) => q.s.match(/^<urn:knl:entity:(\w+)>$/)?.[1] ?? [])
  for (const id of new Set(ids)) requested.delete(id)
  set((s) => {
    const summaries = { ...s.summaries }
    for (const id of ids) delete summaries[id]
    return { summaries, revision: s.revision + 1 }
  })
  rememberDrafts([...offeredItems(), ...get().items])
  for (const id of new Set(ids)) needSummary(id)
  // Histories must not keep nodes that no longer exist, for instance after undoing a creation.
  await Promise.all(personalNodes(changes.remove).map((id) => repo.forgetHistory(id))).catch(offline)
  await sync()
}

export async function applyStack() {
  const { items, busy } = get()
  if (!items.length || busy === 'applying') return
  checkRun++ // Cancels a running check.
  set({ busy: 'applying' })
  try {
    // Checked again right before writing: another device may have changed the graph.
    const check = await checkStack(items, repo, wikidata)
    if (check.error) return set({ check, checkError: '', busy: null })
    const changes = await buildChanges(check, repo, wikidata)
    await repo.client.update(toUpdate(changes))
    set((s) => ({
      busy: null, items: [], check: null, future: [],
      past: [...s.past, { before: items, after: [], changes }].slice(-100),
    }))
    const at = new Date().toISOString()
    // Dates, amounts and the template vocabulary would only clutter the history.
    const values = new Set(changes.insert.flatMap((q) => (q.p === 'rdf:value' ? [q.s] : [])))
    const own = personalNodes(changes.insert.filter((q) => !values.has(q.s))).filter((id) => !(id in VOCABULARY))
    await Promise.all(own.map((id) => repo.touch(id, 'lastStacked', at)))
    // The graph is written: failing to remember how is no reason to report a failure.
    await repo.saveApplied(newItemId(), at, JSON.stringify(items)).catch(offline)
    await saveStack()
    await afterWrite(changes)
    notify(t('stack.applied'), true)
  } catch (e) {
    set({ busy: null, checkError: messageOf(e) })
    notify(t('stack.failed', messageOf(e)))
  }
}

async function travel(direction: 'undo' | 'redo') {
  if (locked()) return
  const { past, future } = get()
  const edit = direction === 'undo' ? past.at(-1) : future.at(-1)
  if (!edit) return
  if (edit.changes) {
    checkRun++
    set({ busy: 'applying' })
    try {
      await repo.client.update(toUpdate(direction === 'undo' ? invert(edit.changes) : edit.changes))
    } catch (e) {
      set({ busy: null })
      return notify(t('stack.failed', messageOf(e)))
    }
    set({ busy: null })
  }
  if (direction === 'undo') setItems(edit.before, { past: past.slice(0, -1), future: [...future, edit] })
  else setItems(edit.after, { past: [...past, edit], future: future.slice(0, -1) })
  if (edit.changes) {
    await saveStack()
    await afterWrite(direction === 'undo' ? invert(edit.changes) : edit.changes)
  }
}
export const undo = () => travel('undo')
export const redo = () => travel('redo')

/** The star on a node acts at once, without going through the stack. */
export async function toggleFavorite(id: EntityId) {
  const op: OpName = get().favorites.has(id) ? 'removeFavorite' : 'addFavorite'
  try {
    const check = await checkStack(
      [{ id: 'node', kind: 'entity', entity: id }, { id: 'op', kind: 'op', op }], repo, wikidata,
    )
    // "Already done" on another device is the wanted result.
    if (!check.error) await repo.client.update(toUpdate(await buildChanges(check, repo, wikidata)))
    await sync()
  } catch (e) {
    notify(t('stack.failed', messageOf(e)))
  }
}

export async function clearHistory(which: 'lastVisited' | 'lastStacked' | 'applied') {
  try {
    if (which === 'applied') await repo.forgetApplied()
    else await repo.clearHistory(which)
    set((s) => ({ revision: s.revision + 1 }))
    await sync()
    notify(t('settings.cleared'))
  } catch (e) {
    notify(t('stack.failed', messageOf(e)))
  }
}

export async function refreshFromWikidata(id: EntityId) {
  await wikidata.cache.forget(id)
  requested.delete(id)
  needSummary(id)
  set((s) => ({ revision: s.revision + 1 }))
}

export function rememberAction(id: string) {
  const recentActions = [id, ...get().recentActions.filter((a) => a !== id)]
  set({ recentActions })
  if (loaded) repo.saveDoc('actions', JSON.stringify(recentActions)).catch(offline)
}

const REFRESH = 'refresh'
/**
 * Loads the latest interface whatever the browser kept. Personal data, settings and the
 * Wikidata cache are not concerned.
 */
export async function refreshInterface() {
  notify(t('refresh.running'))
  await saveStack()
  const page = location.origin + location.pathname
  try {
    // Replaces the cached page; the files it names change with each version.
    const res = await fetch(page, { cache: 'reload' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
  } catch (e) {
    // Reloading now would replace a working page by a browser error.
    return notify(t('refresh.failed', messageOf(e)))
  }
  // A new address also gets past the caches between the browser and the site.
  location.replace(`${page}?${REFRESH}=${Date.now()}${location.hash}`)
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Downloads both the knowledge and the app state, as standard N-Quads. */
export async function exportGraph() {
  try {
    const res = await fetch(`${normalizeServerUrl(get().settings.server)}/store`, { headers: { Accept: 'application/n-quads' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    download(await res.blob(), `knl-${new Date().toISOString().slice(0, 10)}.nq`)
  } catch (e) {
    notify(t('stack.failed', messageOf(e)))
  }
}

export function start() {
  if (new URLSearchParams(location.search).has(REFRESH)) history.replaceState(null, '', location.pathname + location.hash)
  applyAppearance(get().settings)
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyAppearance(get().settings))
  followHash()
  window.addEventListener('popstate', followHash)
  window.addEventListener('hashchange', followHash)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void saveStack()
    else void sync()
  })
  void sync()
}
