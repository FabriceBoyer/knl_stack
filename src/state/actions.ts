import {
  BookOpen, Braces, CirclePlus, Clock, Copy, CornerDownLeft, Download, Eraser, ExternalLink, FileCheck, Heart, HeartOff, History, Layers,
  Link2, Link2Off, ListPlus, Moon, PencilLine, Play, Redo2, RefreshCw, Search, Settings2, Star, Trash2, Undo2, ArrowDownUp,
  type LucideIcon,
} from 'lucide-react'
import { isPersonal, isWikidata, newItemId } from '../core/model'
import type { OpName } from '../core/stack'
import type { Key } from '../i18n'
import { resolveTheme } from './settings'
import {
  applyStack, clearStack, currentSelection, exportGraph, focusSearch, isDraft, pushEntity, pushOp, redo, refreshFromWikidata,
  rememberAction, removeItem, replaceItems, restoreLast, show, undo, updateSettings, useStore,
} from './store'

export type Category = 'view' | 'stackable' | 'stack' | 'tool'
export interface Action {
  id: string
  label: Key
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
  { id: 'showFavorites', label: 'action.showFavorites', category: 'view', icon: Star, run: () => show('history', { tab: 'favorites' }) },
  { id: 'showNavHistory', label: 'action.showNavHistory', category: 'view', icon: Clock, run: () => show('history', { tab: 'nav' }) },
  { id: 'showStackHistory', label: 'action.showStackHistory', category: 'view', icon: History, run: () => show('history', { tab: 'stack' }) },
  { id: 'showDocs', label: 'action.showDocs', category: 'view', icon: BookOpen, run: () => show('docs') },
  { id: 'showSettings', label: 'action.showSettings', category: 'view', icon: Settings2, run: () => show('settings') },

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

  { id: 'refresh', label: 'action.refresh', category: 'tool', icon: RefreshCw, run: () => void refreshFromWikidata(currentSelection()!), enabled: selectedWikidata },
  {
    id: 'openWikidata', label: 'action.openWikidata', category: 'tool', icon: ExternalLink, enabled: selectedWikidata,
    run: () => {
      window.open(`https://www.wikidata.org/entity/${currentSelection()}`, '_blank', 'noopener')
    },
  },
  { id: 'export', label: 'action.export', category: 'tool', icon: Download, run: () => void exportGraph(), enabled: () => state().status === 'online' },
  {
    id: 'toggleTheme', label: 'action.toggleTheme', category: 'tool', icon: Moon,
    run: () => updateSettings({ theme: resolveTheme(state().settings) === 'dark' ? 'light' : 'dark' }),
  },
]
const byId = new Map(ACTIONS.map((a) => [a.id, a]))
export const action = (id: string) => byId.get(id)!
export const isEnabled = (a: Action) => a.enabled?.() ?? true

export function runAction(a: Action) {
  if (!isEnabled(a)) return
  useStore.setState({ sheet: null })
  rememberAction(a.id)
  a.run()
}
