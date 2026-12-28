import { Search, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { fold, pickText } from '../core/model'
import { ACTIONS, isEnabled, runAction, type Category } from '../state/actions'
import { currentSelection, pushEdit, pushNew, show, useStore } from '../state/store'
import { arrowNavigation, useLang, useT } from './hooks'
import { Segments } from './SearchPanel'

const closeSheet = () => useStore.setState({ sheet: null })
const hasKeyboard = () => matchMedia('(hover: hover) and (pointer: fine)').matches

/** A native modal dialog: focus trap, Escape and the Android back gesture come with it. */
function Sheet({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog ref={ref} className={`sheet ${className ?? ''}`} aria-label={title} onClose={closeSheet}
      onClick={(e) => e.target === e.currentTarget && closeSheet()}>
      <div className="sheet-body">
        <header><h2>{title}</h2><button className="icon-button" aria-label={t('close')} onClick={closeSheet}><X /></button></header>
        {children}
      </div>
    </dialog>
  )
}

function Palette() {
  const t = useT()
  const [text, setText] = useState('')
  const [category, setCategory] = useState<Category | 'all'>('all')
  // Order is fixed while the palette is open: the last used actions come first.
  const [recent] = useState(() => useStore.getState().recentActions)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // On a phone, the keyboard would hide the list: it opens only on demand.
    if (hasKeyboard()) input.current?.focus()
  }, [])
  const age = (id: string) => (recent.includes(id) ? recent.indexOf(id) : Infinity)
  const words = fold(text).split(/\s+/).filter(Boolean)
  const shown = ACTIONS.filter((a) => {
    const haystack = fold(`${t(a.label)} ${t(`cat.${a.category}`)} ${a.id}`)
    return (category === 'all' || a.category === category) && words.every((w) => haystack.includes(w))
  }).sort((a, b) => (age(a.id) === age(b.id) ? 0 : age(a.id) - age(b.id)))

  return (
    <Sheet title={t('palette.title')} className="palette">
      <div onKeyDown={arrowNavigation} className="palette-content">
        <form className="search-field" onSubmit={(e) => {
          e.preventDefault()
          const first = shown.find(isEnabled)
          if (first) runAction(first)
        }}>
          <Search aria-hidden />
          <input ref={input} type="search" enterKeyHint="go" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('palette.search')} aria-label={t('palette.search')} />
        </form>
        <Segments value={category} onChange={setCategory}
          options={[['all', 'palette.all'], ['stackable', 'cat.stackable'], ['stack', 'cat.stack'], ['view', 'cat.view'], ['tool', 'cat.tool']]} />
        <ul className="palette-list">
          {shown.map((a) => (
            <li key={a.id}>
              <button data-nav disabled={!isEnabled(a)} onClick={() => runAction(a)}>
                <span className="action-icon" data-tone={a.category}><a.icon /></span>
                <span className="clip">{t(a.label)}</span>
                {a.keys && <kbd>{a.keys}</kbd>}
              </button>
            </li>
          ))}
          {!shown.length && <li className="muted hint">{t('palette.empty')}</li>}
        </ul>
      </div>
    </Sheet>
  )
}

function NodeForm({ mode }: { mode: 'create' | 'edit' }) {
  const t = useT()
  const lang = useLang()
  const [initial] = useState(() => {
    const s = useStore.getState()
    const id = currentSelection(s)
    if (mode === 'create' || !id) return { id: undefined, label: s.searchText.trim(), description: '' }
    const summary = s.summaries[id]
    return { id, label: pickText(summary?.labels, lang) ?? '', description: pickText(summary?.descriptions, lang) ?? '' }
  })
  const [kind, setKind] = useState<'node' | 'property'>('node')
  const [label, setLabel] = useState(initial.label)
  const [description, setDescription] = useState(initial.description)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = { label: label.trim(), description: description.trim(), lang }
    if (!text.label) return
    if (initial.id) pushEdit(initial.id, text)
    else pushNew(kind, text)
    show('stack')
  }
  return (
    <Sheet title={t(mode === 'create' ? 'form.create' : 'form.edit')}>
      <form className="node-form" onSubmit={submit}>
        {mode === 'create' && <Segments value={kind} onChange={setKind} label={t('form.kind')} options={[['node', 'form.node'], ['property', 'form.property']]} />}
        <label>{t('form.label')}<input ref={input} required value={label} onChange={(e) => setLabel(e.target.value)} autoComplete="off" enterKeyHint="next" /></label>
        <label>{t('form.description')}<input value={description} onChange={(e) => setDescription(e.target.value)} autoComplete="off" enterKeyHint="done" /><small>{t('form.descriptionHint')}</small></label>
        <button className="button" data-primary disabled={!label.trim()}>{t(mode === 'create' ? 'form.submitCreate' : 'form.submitEdit')}</button>
      </form>
    </Sheet>
  )
}

export function Sheets() {
  const sheet = useStore((s) => s.sheet)
  if (!sheet) return null
  return sheet === 'palette' ? <Palette /> : <NodeForm key={sheet} mode={sheet} />
}
