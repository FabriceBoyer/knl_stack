import { Search } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { describeLinks, joinDescription } from '../core/describe'
import { fold, isProperty, pickText } from '../core/model'
import { ACTIONS, isEnabled, runAction, templateActions, type Action, type Category } from '../state/actions'
import { currentSelection, pushEdit, pushNew, show, useStore } from '../state/store'
import { arrowNavigation, useLang, useT } from './hooks'
import { Segments } from './SearchPanel'
import { ImportSheet } from './ImportSheet'
import { ScanSheet } from './ScanSheet'
import { ServerSheet } from './ServerSheet'
import { Sheet } from './Sheet'
import { AutoDescription, SaveTemplateSheet, SlotsSheet, TemplatesSheet, ValueSheet } from './TemplateSheets'

const hasKeyboard = () => matchMedia('(hover: hover) and (pointer: fine)').matches

function Palette() {
  const t = useT()
  const lang = useLang()
  const templates = useStore((s) => s.templates)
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
  const nameOf = (a: Action) => pickText(a.name, lang) ?? t(a.label)
  const shown = [...ACTIONS, ...templateActions(templates)].filter((a) => {
    const haystack = fold(`${nameOf(a)} ${t(`cat.${a.category}`)} ${a.id}`)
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
          options={[['all', 'palette.all'], ['stackable', 'cat.stackable'], ['stack', 'cat.stack'], ['template', 'cat.template'], ['view', 'cat.view'], ['tool', 'cat.tool']]} />
        <ul className="palette-list">
          {shown.map((a) => (
            <li key={a.id}>
              <button data-nav disabled={!isEnabled(a)} onClick={() => runAction(a)}>
                <span className="action-icon" data-tone={a.category}><a.icon /></span>
                <span className="clip">{nameOf(a)}</span>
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
    if (mode === 'create' || !id) return { id: undefined, label: s.searchText.trim(), description: '', auto: true, links: [] }
    const summary = s.summaries[id]
    return { id, label: pickText(summary?.labels, lang) ?? '', description: pickText(summary?.descriptions, lang) ?? '', auto: summary?.auto !== false, links: summary?.links ?? [] }
  })
  const [kind, setKind] = useState<'node' | 'property'>('node')
  const [label, setLabel] = useState(initial.label)
  const [description, setDescription] = useState(initial.description)
  const [auto, setAuto] = useState(initial.auto)
  const deduced = useStore((s) => describeLinks(initial.links, s.summaries, lang))
  const node = initial.id ? !isProperty(initial.id) : kind === 'node'
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = { label: label.trim(), description: description.trim(), lang, ...(node && !auto && { auto: false as const }) }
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
        {node && <AutoDescription value={auto} onChange={setAuto} preview={deduced && joinDescription(description, deduced)} />}
        <button className="button" data-primary disabled={!label.trim()}>{t(mode === 'create' ? 'form.submitCreate' : 'form.submitEdit')}</button>
      </form>
    </Sheet>
  )
}

export function Sheets() {
  const sheet = useStore((s) => s.sheet)
  if (!sheet) return null
  switch (sheet) {
    case 'palette': return <Palette />
    case 'templates': return <TemplatesSheet />
    case 'slots': return <SlotsSheet />
    case 'value': return <ValueSheet />
    case 'server': return <ServerSheet />
    case 'scan': return <ScanSheet />
    case 'import': return <ImportSheet />
    case 'saveTemplate': return <SaveTemplateSheet />
    default: return <NodeForm key={sheet} mode={sheet} />
  }
}
