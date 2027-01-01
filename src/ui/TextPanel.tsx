import { ClipboardPaste, Crosshair, Eraser, Layers, Link2, ListPlus, PencilLine, Plus, Search, Tag, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { isProperty, newEntityId, type EntityId } from '../core/model'
import type { NodeText } from '../core/stack'
import { hintsIn, moveMarks, nameForm, touchWord, valueIn, wordsOf, type Mark as TextMark, type Span } from '../core/text'
import { VOCABULARY } from '../core/templates'
import { draftOf, notify, pushAll, pushLink, rememberDrafts, repository, saveNotes, settledNode, useStore, type Picked, type Role } from '../state/store'
import { Label, Mark } from './Entity'
import { usePersonal, useLang, useT, useTexts } from './hooks'
import { SourceChoices } from './Sources'
import { Segments } from './SearchPanel'
import { useSearch, type Kind } from './useSearch'

const ROLES: Role[] = ['s', 'p', 'o']

/** What is being looked for: some words of the text, or a missing part of the link. */
interface Target {
  span?: Span
  role?: Role
}

/** From a text to a stack: words become entities, entities become links. */
export function TextPanel() {
  const t = useT()
  const lang = useLang()
  const { text, marks, link } = useStore((s) => s.notes)
  const [editing, setEditing] = useState(!text.trim())
  const [target, setTarget] = useState<Target | null>(null)
  const [changing, setChanging] = useState(false)
  const known = usePersonal('views', () => repository().labels()).data

  // New nodes keep their name here even after the page was loaded again.
  useEffect(() => rememberDrafts([...marks, ...Object.values(link)].flatMap((m) => (m?.draft ? [{ id: m.entity, kind: 'entity' as const, entity: m.entity, draft: m.draft }] : []))), [marks, link])

  const names = useMemo(() => {
    const map = new Map<string, Set<EntityId>>()
    const add = (name: string, id: EntityId) => {
      const form = nameForm(name)
      if (form.length > 2) map.set(form, (map.get(form) ?? new Set()).add(id))
    }
    for (const [id, v] of Object.entries(VOCABULARY)) for (const name of Object.values(v.labels!)) add(name, id)
    for (const k of known ?? []) add(k.label, k.id)
    return new Map([...map].map(([k, ids]) => [k, [...ids]]))
  }, [known])
  const ids = useMemo(() => new Set((known ?? []).map((k) => k.id)), [known])
  const words = useMemo(() => wordsOf(text), [text])
  const hints = useMemo(() => hintsIn(text, names, lang), [text, names, lang])

  const span = target?.span
  const mark = span && marks.find((m) => m.start === span.start && m.end === span.end)

  const place = (picked: Picked, role?: Role) => {
    const { link: now } = useStore.getState().notes
    const free = role ?? (isProperty(picked.entity) ? (now.p ? undefined : 'p') : (['s', 'o'] as Role[]).find((r) => !now[r]))
    if (free) saveNotes({ link: { ...now, [free]: picked } })
  }
  const pick = (picked: Picked) => {
    if (span) saveNotes({ marks: [...marks.filter((m) => m.end <= span.start || m.start >= span.end), { ...span, ...picked }].sort((a, b) => a.start - b.start) })
    place(picked, target?.role)
    setTarget(null)
    setChanging(false)
  }
  const touch = (word: Span) => {
    setChanging(false)
    const taken = marks.find((m) => word.start >= m.start && word.end <= m.end)
    if (taken) return setTarget(span?.start === taken.start && span.end === taken.end ? null : { span: { start: taken.start, end: taken.end } })
    // The first touch takes a known name whole; the next ones adjust.
    const hint = !span || word.end < span.start || word.start > span.end ? hints.find((h) => word.start >= h.start && word.end <= h.end && !marks.some((m) => m.start < h.end && m.end > h.start)) : undefined
    const next = mark ? word : touchWord(words, span, word)
    // A choice never runs over a word that is converted already.
    const free = next && marks.some((m) => m.start < next.end && m.end > next.start) ? word : next
    const adjacent = span && !mark && free && (free.start === span.start || free.end === span.end)
    setTarget(free ? { span: hint && !adjacent ? { start: hint.start, end: hint.end } : free } : null)
  }
  const edit = (value: string) => saveNotes({ text: value, marks: moveMarks(text, value, marks) })

  if (editing) {
    const done = () => {
      setTarget(null)
      setEditing(false)
    }
    return (
      <>
        <div className="panel-scroll text-edit">
          <textarea aria-label={t('text.field')} placeholder={t('text.placeholder')} value={text} onChange={(e) => edit(e.target.value)} />
        </div>
        <div className="panel-foot">
          <div className="text-pair">
            <button className="button" onClick={() => {
              void navigator.clipboard?.readText().then((v) => v.trim() && edit(v), () => notify(t('text.noPaste')))
              if (!navigator.clipboard) notify(t('text.noPaste'))
            }}><ClipboardPaste />{t('text.paste')}</button>
            <button className="button" disabled={!text} onClick={() => edit('')}><Eraser />{t('search.clear')}</button>
          </div>
          <button className="button" data-primary disabled={!text.trim()} onClick={done}>{t('text.start')}</button>
        </div>
      </>
    )
  }

  const searching = target && (!mark || changing)
  const phrase = span ? text.slice(span.start, span.end) : ''
  return (
    <>
      <div className="panel-scroll">
        <div className="text-words" role="group" aria-label={t('text.field')}>
          {render(text, words, marks, hints, span, touch)}
        </div>
        {!marks.length && !target && <p className="muted hint">{t('text.hint')}</p>}
        <button className="chip" onClick={() => setEditing(true)}><PencilLine aria-hidden />{t('text.edit')}</button>
      </div>
      <div className="panel-foot text-foot">
        {searching ? (
          <Finder key={span ? `${span.start}-${span.end}` : target.role} phrase={phrase} role={target.role ?? (link.s && !link.p ? 'p' : undefined)} forced={target.role !== undefined}
            known={ids} first={names.get(nameForm(phrase)) ?? []} onPick={pick} onClose={() => {
              setTarget(null)
              setChanging(false)
            }} />
        ) : mark ? (
          <MarkActions mark={mark} onPlace={(role) => {
            place(mark, role)
            setTarget(null)
          }} onChange={() => setChanging(true)} onRemove={() => {
            saveNotes({ marks: marks.filter((m) => m !== mark) })
            setTarget(null)
          }} onClose={() => setTarget(null)} />
        ) : (
          <>
            <div className="link-parts" role="group" aria-label={t('text.link')}>
              {ROLES.map((r) => {
                const part = link[r]
                return (
                  <div key={r} className="link-part" data-role={r} data-filled={part ? true : undefined}>
                    <button onClick={() => setTarget({ role: r })}><small>{t(`table.${r}`)}</small><span>{part ? <Label id={part.entity} /> : t('slots.choose')}</span></button>
                    {part && <button className="icon-button" aria-label={t('text.empty', t(`table.${r}`))} onClick={() => saveNotes({ link: { ...link, [r]: undefined } })}><X /></button>}
                  </div>
                )
              })}
            </div>
            <button className="button" data-primary disabled={!link.s || !link.p || !link.o} onClick={() => pushLink(link.s!, link.p!, link.o!)}><Link2 />{t('text.pushLink')}</button>
            {marks.length > 0 && <button className="button" data-tone="stack" onClick={() => pushAll(marks)}><Layers />{t('text.pushAll', marks.length)}</button>}
          </>
        )}
      </div>
    </>
  )
}

/** The text itself, with each word as a button; a converted name is a single one. */
function render(text: string, words: Span[], marks: TextMark[], hints: Span[], span: Span | undefined, touch: (w: Span) => void) {
  const out = []
  let at = 0
  for (const w of words) {
    if (w.start < at) continue
    const mark = marks.find((m) => m.start === w.start)
    const piece = mark ?? w
    if (w.start > at) out.push(text.slice(at, w.start))
    // The punctuation that follows never starts a line on its own.
    const after = text.slice(piece.end).match(/^[^\s\p{L}\p{N}€$£]+/u)?.[0] ?? ''
    out.push(
      <span key={w.start} className="word"><button data-kind={mark ? (isProperty(mark.entity) ? 'property' : 'node') : undefined} data-hint={(!mark && hints.some((h) => w.start >= h.start && w.end <= h.end)) || undefined}
        aria-pressed={!!span && w.start >= span.start && w.end <= span.end} onClick={() => touch(piece)}>
        {text.slice(piece.start, piece.end)}
      </button>{after}</span>,
    )
    at = piece.end + after.length
  }
  return [...out, text.slice(at)]
}

function Finder({ phrase, role, forced, first, known, onPick, onClose }: { phrase: string; known: Set<EntityId>; role?: Role; forced: boolean; first: EntityId[]; onPick: (p: Picked) => void; onClose: () => void }) {
  const t = useT()
  const lang = useLang()
  const [text, setText] = useState(phrase)
  const [kind, setKind] = useState<Kind>(!forced ? 'all' : role === 'p' ? 'properties' : 'nodes')
  const { groups, loading, error } = useSearch(text, kind)
  const value = kind === 'properties' ? undefined : valueIn(text, lang)
  const fits = (id: EntityId) => kind === 'all' || isProperty(id) === (kind === 'properties')
  const ids = [...new Set([...(text === phrase ? first.filter(fits) : []), ...groups.flatMap((g) => g.ids)])]
  // After a subject, a relation is the most likely; an exact name still wins.
  const sorted = kind === 'all' && role === 'p' ? [...first, ...ids.filter((id) => !first.includes(id)).sort((a, b) => Number(isProperty(b)) - Number(isProperty(a)))] : ids
  const name = text.trim()
  const create = (k: 'node' | 'property') => onPick({ entity: newEntityId(k), draft: { label: name, description: '', lang } })
  return (
    <>
      <div className="finder-top">
        <div className="search-field"><Search aria-hidden /><input type="search" autoComplete="off" autoFocus={!phrase} aria-label={t('text.search')} placeholder={t('slots.choose')} value={text} onChange={(e) => setText(e.target.value)} /></div>
        <button className="icon-button" aria-label={t('table.close')} title={t('table.close')} onClick={onClose}><X /></button>
      </div>
      {!forced && <Segments value={kind} onChange={setKind} options={[['all', 'search.all'], ['nodes', 'search.nodes'], ['properties', 'text.relations']]} />}
      <ul className="results finder-results">
        {value && <li><button className="row-main" onClick={() => void settledNode(value).then(onPick)}><Mark id={value.id} /><span className="row-text"><span className="row-label">{value.text.labels![lang]}</span><span className="row-description">{value.text.descriptions![lang]}</span></span></button></li>}
        {sorted.slice(0, 12).map((id) => <Choice key={id} id={id} onPick={() => onPick({ entity: id, draft: draftOf(id) ?? (known.has(id) ? undefined : VOCABULARY[id]) })} />)}
        {loading && <li className="muted hint" role="status">{t('search.loading')}</li>}
        {!loading && error && <li className="muted hint">{t('search.failed', error)}</li>}
        {kind !== 'properties' && <SourceChoices text={text} onPick={(entity, draft) => onPick({ entity, draft })} />}
        {name && kind !== 'properties' && <li><button className="row-main create" onClick={() => create('node')}><Plus /><span className="row-label">{t('text.createNode', name)}</span></button></li>}
        {name && kind !== 'nodes' && <li><button className="row-main create" onClick={() => create('property')}><Plus /><span className="row-label">{t('text.createProperty', name)}</span></button></li>}
      </ul>
    </>
  )
}
function Choice({ id, onPick }: { id: EntityId; onPick: () => void }) {
  const t = useT()
  const lang = useLang()
  const { label, description } = useTexts(id)
  const draft: NodeText | undefined = label === id ? VOCABULARY[id] : undefined
  return (
    <li><button className="row-main" onClick={onPick}><Mark id={id} /><span className="row-text">
      {isProperty(id) && <span className="row-property">{t('text.relation')}</span>}
      <span className="row-label">{draft?.labels?.[lang] ?? label}</span><span className="row-description">{draft?.descriptions?.[lang] ?? description}</span>
    </span></button></li>
  )
}

function MarkActions({ mark, onPlace, onChange, onRemove, onClose }: { mark: TextMark; onPlace: (r: Role) => void; onChange: () => void; onRemove: () => void; onClose: () => void }) {
  const t = useT()
  const property = isProperty(mark.entity)
  return (
    <>
      <div className="cell-name">
        <strong><Mark id={mark.entity} /> <Label id={mark.entity} /></strong>
        <button className="icon-button" aria-label={t('table.close')} title={t('table.close')} onClick={onClose}><X /></button>
      </div>
      <div className="tiles">
        {property ? <button className="tile" data-tone="link" onClick={() => onPlace('p')}><Tag /><span>{t('table.p')}</span></button> : (
          <>
            <button className="tile" data-tone="view" onClick={() => onPlace('s')}><Crosshair /><span>{t('table.s')}</span></button>
            <button className="tile" data-tone="view" onClick={() => onPlace('o')}><Crosshair /><span>{t('table.o')}</span></button>
          </>
        )}
        <button className="tile" data-tone="stack" onClick={() => pushAll([mark])}><ListPlus /><span>{t('entity.push')}</span></button>
        <button className="tile" data-tone="tool" onClick={onChange}><Search /><span>{t('text.change')}</span></button>
        <button className="tile" data-tone="tool" onClick={onRemove}><Eraser /><span>{t('text.unmark')}</span></button>
      </div>
    </>
  )
}
