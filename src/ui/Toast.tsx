import { useEffect } from 'react'
import { undo, useStore } from '../state/store'
import { useT } from './hooks'

export function Toast() {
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
