import {
  BookmarkPlus, BookOpen, NotebookText, CalendarClock, CalendarDays, Coins, LayoutTemplate, ListChecks, MapPin, UserRound, Braces, CheckCheck, CirclePlus, Clock, Copy, CornerDownLeft, Download, Eraser, ExternalLink, FileCheck, Heart, HeartOff, History, Layers,
  Link2, Link2Off, ListPlus, Moon, PencilLine, Play, Redo2, RefreshCw, RotateCw, Search, Settings2, Star, Trash2, Undo2, ArrowDownUp,
  CalendarArrowDown, Server, ScanBarcode, ScanText, Table2, TextSelect, UsersRound, Waypoints, type LucideIcon,
} from 'lucide-react'
import { BUILT_IN, slotOf, type Template } from '../core/templates'
import { isPersonal, isProperty, isWikidata, newItemId, wikidataPage, type Texts } from '../core/model'
import { ME } from '../core/special'
import type { OpName } from '../core/stack'
import type { Key } from '../i18n'
import { exportCalendar } from './reminders'
import { resolveTheme } from './settings'
import {
  applyStack, applyTemplate, clearStack, currentSelection, exportGraph, focusSearch, isDraft, openSlots, pushEntity, pushHere, pushMe, pushNow, pushOp, pushToday, redo, refreshFromWikidata, refreshInterface,
  rememberAction, removeItem, replaceItems, restoreLast, searchNear, show, undo, updateSettings, useStore,
} from './store'

export type Category = 'view' | 'stackable' | 'stack' | 'template' | 'tool'
export interface Action {
  id: string
  label: Key
  /** Text to display instead of `label`, for templates. */
  name?: Texts
  category: Category
  icon: LucideIcon
  run: () => void
  enabled?: () => boolean
  keys?: string
}

const state = useStore.getState
const selected = () => currentSelection() !== undefined
const selectedWikidata = () => isWikidata(currentSelection() ?? '')

const op = (name: OpName, icon: LucideIcon): Action => ({
  id: name, label: `action.${name}` as Key, category: 'stackable', icon,
  run: () => {
    pushOp(name)
    show('stack')
  },
})

export const ACTIONS: Action[] = [
  { id: 'showSearch', label: 'action.showSearch', category: 'view', icon: Search, run: () => focusSearch(), keys: '/' },
  { id: 'showSelection', label: 'action.showSelection', category: 'view', icon: Braces, run: () => show('selection') },
  { id: 'showStack', label: 'action.showStack', category: 'view', icon: Layers, run: () => show('stack') },
  { id: 'showCalendar', label: 'action.showCalendar', category: 'view', icon: CalendarDays, run: () => show('views', { view: 'calendar' }) },
  { id: 'showJournal', label: 'action.showJournal', category: 'view', icon: NotebookText, run: () => show('views', { view: 'journal' }) },
  { id: 'showPeople', label: 'action.showPeople', category: 'view', icon: UsersRound, run: () => show('views', { view: 'people', person: null }) },
  { id: 'showMe', label: 'action.showMe', category: 'view', icon: UserRound, run: () => show('views', { view: 'people', person: ME }) },
  { id: 'showTable', label: 'action.showTable', category: 'view', icon: Table2, run: () => show('views', { view: 'table' }) },
  { id: 'showText', label: 'action.showText', category: 'view', icon: TextSelect, run: () => show('views', { view: 'text' }) },
  { id: 'searchNear', label: 'action.searchNear', category: 'view', icon: Waypoints, run: () => { const id = currentSelection(); if (id && !isProperty(id)) searchNear(id); else { useStore.setState({ searchMode: 'near' }); show('search') } } },
  { id: 'showFavorites', label: 'action.showFavorites', category: 'view', icon: Star, run: () => show('history', { tab: 'favorites' }) },
  { id: 'showNavHistory', label: 'action.showNavHistory', category: 'view', icon: Clock, run: () => show('history', { tab: 'nav' }) },
  { id: 'showStackHistory', label: 'action.showStackHistory', category: 'view', icon: History, run: () => show('history', { tab: 'stack' }) },
  { id: 'showApplied', label: 'action.showApplied', category: 'view', icon: CheckCheck, run: () => show('history', { tab: 'applied' }) },
  { id: 'showDocs', label: 'action.showDocs', category: 'view', icon: BookOpen, run: () => show('docs') },
  { id: 'showSettings', label: 'action.showSettings', category: 'view', icon: Settings2, run: () => show('settings') },
  { id: 'scan', label: 'action.scan', category: 'view', icon: ScanBarcode, run: () => useStore.setState({ sheet: 'scan' }) },

  op('addLink', Link2),
  op('removeLink', Link2Off),
  op('addJustification', FileCheck),
  op('addFavorite', Heart),
  op('removeFavorite', HeartOff),
  {
    id: 'editNode', label: 'action.editNode', category: 'stackable', icon: PencilLine,
    run: () => useStore.setState({ sheet: 'edit' }),
    enabled: () => {
      const id = currentSelection()
      return id !== undefined && isPersonal(id) && !isDraft(id)
    },
  },
  op('deleteNode', Trash2),

  { id: 'apply', label: 'action.apply', category: 'stack', icon: Play, run: () => { show('stack'); void applyStack() }, enabled: () => state().items.length > 0, keys: 'Ctrl+Enter' },
  { id: 'addSelection', label: 'action.addSelection', category: 'stack', icon: ListPlus, run: () => pushEntity(currentSelection()!), enabled: selected },
  { id: 'create', label: 'action.create', category: 'stack', icon: CirclePlus, run: () => useStore.setState({ sheet: 'create' }) },
  { id: 'undo', label: 'action.undo', category: 'stack', icon: Undo2, run: () => void undo(), enabled: () => state().past.length > 0, keys: 'Ctrl+Z' },
  { id: 'redo', label: 'action.redo', category: 'stack', icon: Redo2, run: () => void redo(), enabled: () => state().future.length > 0, keys: 'Ctrl+Shift+Z' },
  { id: 'removeLast', label: 'action.removeLast', category: 'stack', icon: CornerDownLeft, run: () => removeItem(state().items.at(-1)!.id), enabled: () => state().items.length > 0 },
  { id: 'restoreLast', label: 'action.restoreLast', category: 'stack', icon: History, run: restoreLast, enabled: () => state().removed.length > 0 },
  { id: 'clear', label: 'action.clear', category: 'stack', icon: Eraser, run: clearStack, enabled: () => state().items.length > 0 },
  {
    id: 'duplicateLast', label: 'action.duplicateLast', category: 'stack', icon: Copy,
    run: () => replaceItems([...state().items, { ...state().items.at(-1)!, id: newItemId() }]),
    enabled: () => state().items.length > 0,
  },
  {
    id: 'swapLast', label: 'action.swapLast', category: 'stack', icon: ArrowDownUp,
    run: () => {
      const { items } = state()
      replaceItems([...items.slice(0, -2), items.at(-1)!, items.at(-2)!])
    },
    enabled: () => state().items.length > 1,
  },

  { id: 'pushMe', label: 'action.pushMe', category: 'stack', icon: UserRound, run: () => void pushMe() },
  { id: 'pushToday', label: 'action.pushToday', category: 'stack', icon: CalendarDays, run: () => void pushToday() },
  { id: 'pushNow', label: 'action.pushNow', category: 'stack', icon: CalendarClock, run: () => void pushNow() },
  { id: 'pushHere', label: 'action.pushHere', category: 'stack', icon: MapPin, run: () => void pushHere() },
  { id: 'pushValue', label: 'action.pushValue', category: 'stack', icon: Coins, run: () => useStore.setState({ sheet: 'value' }) },

  { id: 'importDocument', label: 'action.importDocument', category: 'template', icon: ScanText, run: () => useStore.setState({ sheet: 'import' }) },
  { id: 'templates', label: 'action.templates', category: 'template', icon: LayoutTemplate, run: () => useStore.setState({ sheet: 'templates' }) },
  { id: 'fillSlots', label: 'action.fillSlots', category: 'template', icon: ListChecks, run: () => openSlots(), enabled: () => state().items.some(slotOf) },
  { id: 'saveTemplate', label: 'action.saveTemplate', category: 'template', icon: BookmarkPlus, run: () => useStore.setState({ sheet: 'saveTemplate' }), enabled: () => state().items.length > 0 && state().status === 'online' },

  { id: 'refresh', label: 'action.refresh', category: 'tool', icon: RefreshCw, run: () => void refreshFromWikidata(currentSelection()!), enabled: selectedWikidata },
  {
    id: 'openWikidata', label: 'action.openWikidata', category: 'tool', icon: ExternalLink, enabled: selectedWikidata,
    run: () => {
      window.open(wikidataPage(currentSelection()!), '_blank', 'noopener')
    },
  },
  { id: 'export', label: 'action.export', category: 'tool', icon: Download, run: () => void exportGraph(), enabled: () => state().status === 'online' },
  { id: 'exportCalendar', label: 'action.exportCalendar', category: 'tool', icon: CalendarArrowDown, run: () => void exportCalendar(), enabled: () => state().status === 'online' },
  { id: 'serverHelp', label: 'action.serverHelp', category: 'tool', icon: Server, run: () => useStore.setState({ sheet: 'server' }) },
  { id: 'refreshInterface', label: 'action.refreshInterface', category: 'tool', icon: RotateCw, run: () => void refreshInterface() },
  {
    id: 'toggleTheme', label: 'action.toggleTheme', category: 'tool', icon: Moon,
    run: () => updateSettings({ theme: resolveTheme(state().settings) === 'dark' ? 'light' : 'dark' }),
  },
]
/** Each template is also an action, so the palette finds it by name. */
const templateAction = (template: Template): Action => ({
  id: `template:${template.id}`, label: 'action.templates', name: template.name, category: 'template', icon: LayoutTemplate,
  run: () => void applyTemplate(template),
})
export const templateActions = (saved: Template[]) => [...saved, ...BUILT_IN].map(templateAction)

const byId = new Map(ACTIONS.map((a) => [a.id, a]))
export const action = (id: string) => byId.get(id)!
export const isEnabled = (a: Action) => a.enabled?.() ?? true

export function runAction(a: Action) {
  if (!isEnabled(a)) return
  useStore.setState({ sheet: null })
  rememberAction(a.id)
  a.run()
}
