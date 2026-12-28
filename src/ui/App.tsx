import { ChevronLeft, ChevronRight, Command } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { action, runAction } from '../state/actions'
import { neighbour, PANELS, reconnect, settleOn, show, undo, useStore, type PanelId } from '../state/store'
import { DocsPanel } from './DocsPanel'
import { HistoryPanel } from './HistoryPanel'
import { useT } from './hooks'
import { SearchPanel } from './SearchPanel'
import { SelectionPanel } from './SelectionPanel'
import { SettingsPanel } from './SettingsPanel'
import { Sheets } from './Sheets'
import { StackPanel } from './StackPanel'

const CONTENT: Record<PanelId, ComponentType> = {
  search: SearchPanel, selection: SelectionPanel, stack: StackPanel, history: HistoryPanel, docs: DocsPanel, settings: SettingsPanel,
}

/**
 * All panels side by side in a snapping scroller: swiping is native scrolling,
 * and a wide screen simply shows several panels at once.
 */
function Carousel() {
  const t = useT()
  const track = useRef<HTMLElement>(null)
  const panel = useStore((s) => s.panel)
  const request = useStore((s) => s.panelRequest)
  const [visible, setVisible] = useState<PanelId[]>([panel])

  const measure = useCallback(() => {
    const box = track.current!.getBoundingClientRect()
    const now = PANELS.filter((_, i) => {
      const r = track.current!.children[i].getBoundingClientRect()
      return r.left >= box.left - r.width / 2 && r.right <= box.right + r.width / 2
    })
    setVisible((old) => (old.join() === now.join() ? old : now))
    return now
  }, [])
  const reveal = useCallback((behavior: ScrollBehavior) => {
    const { panel } = useStore.getState()
    const el = track.current!.children[PANELS.indexOf(panel)]
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: calm ? 'instant' : behavior })
  }, [])

  useLayoutEffect(() => {
    reveal(request > 1 ? 'smooth' : 'instant')
  }, [request, reveal])

  useEffect(() => {
    const el = track.current!
    let timer: ReturnType<typeof setTimeout>
    const onScroll = (e: Event) => {
      if (e.target !== el) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        const now = measure()
        if (now.length && !now.includes(useStore.getState().panel)) settleOn(now[0])
      }, 120)
    }
    el.addEventListener('scroll', onScroll)
    const resize = new ResizeObserver(() => {
      reveal('instant')
      measure()
    })
    resize.observe(el)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('scroll', onScroll)
      resize.disconnect()
    }
  }, [measure, reveal])

  return (
    <main ref={track} className="track">
      {PANELS.map((id) => {
        const Content = CONTENT[id]
        return (
          <section key={id} className="panel" data-panel={id} data-active={id === panel || undefined} aria-label={t(`panel.${id}`)}
            inert={!visible.includes(id) && id !== panel}>
            <h2>{t(`panel.${id}`)}</h2>
            <Content />
          </section>
        )
      })}
    </main>
  )
}

function Toolbar() {
  const t = useT()
  const panel = useStore((s) => s.panel)
  const count = useStore((s) => s.items.length)
  const [prev, next] = [neighbour(-1, panel), neighbour(1, panel)]
  return (
    <nav className="toolbar" aria-label={t('toolbar.label')}>
      <button className="toolbar-step" aria-label={t('toolbar.prev', t(`panel.${prev}`))} onClick={() => show(prev)}>
        <ChevronLeft /><span className="clip">{t(`panel.${prev}`)}</span>
      </button>
      <button className="toolbar-palette" onClick={() => useStore.setState({ sheet: 'palette' })}>
        <Command />{t('toolbar.palette')}
        {count > 0 && <span className="count" aria-label={`${t('panel.stack')} : ${count}`}>{count}</span>}
      </button>
      <button className="toolbar-step" aria-label={t('toolbar.next', t(`panel.${next}`))} onClick={() => show(next)}>
        <span className="clip">{t(`panel.${next}`)}</span><ChevronRight />
      </button>
    </nav>
  )
}

function Toast() {
  const t = useT()
  const toast = useStore((s) => s.toast)
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => useStore.setState({ toast: null }), toast.undo ? 5000 : 3500)
    return () => clearTimeout(timer)
  }, [toast])
  return (
    <div className="toast-area" role="status">
      {toast && (
        <div className="toast" key={toast.key}>
          <span className="clip">{toast.text}</span>
          {toast.undo && <button onClick={() => { useStore.setState({ toast: null }); void undo() }}>{t('action.undo')}</button>}
        </div>
      )}
    </div>
  )
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.('input, textarea')
      const command = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      const run = (id: string) => {
        e.preventDefault()
        runAction(action(id))
      }
      if (command && key === 'k') {
        e.preventDefault()
        useStore.setState((s) => ({ sheet: s.sheet === 'palette' ? null : 'palette' }))
      } else if (useStore.getState().sheet) return
      else if (command && key === 'enter') run('apply')
      else if (command && key === 'z' && !typing) run(e.shiftKey ? 'redo' : 'undo')
      else if (key === '/' && !typing) run('showSearch')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

export function App() {
  const t = useT()
  const status = useStore((s) => s.status)
  useShortcuts()
  return (
    <div className="app">
      {status === 'offline' && (
        <div className="banner" role="alert">
          <span>{t('status.offline')}</span>
          <button onClick={() => void reconnect()}>{t('status.retry')}</button>
          <button onClick={() => show('settings')}>{t('status.configure')}</button>
        </div>
      )}
      <Toast />
      <Carousel />
      <Toolbar />
      <Sheets />
    </div>
  )
}
