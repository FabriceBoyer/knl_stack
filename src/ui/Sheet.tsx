import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { closeSheet } from '../state/store'
import { useT } from './hooks'
import { Toast } from './Toast'

/** A native modal dialog: focus trap, Escape and the Android back gesture come with it. */
export function Sheet({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog ref={ref} className={`sheet ${className ?? ''}`} aria-label={title} onClose={closeSheet}
      onClick={(e) => e.target === e.currentTarget && closeSheet()}>
      {/* A modal dialog covers the page, messages included: show them here too. */}
      <Toast />
      <div className="sheet-body">
        <header><h2>{title}</h2><button className="icon-button" aria-label={t('close')} onClick={closeSheet}><X /></button></header>
        {children}
      </div>
    </dialog>
  )
}
