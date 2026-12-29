import { LayoutTemplate, ListPlus, MapPin, Plus, ScanText, Search, Trash2, UserRound, X } from 'lucide-react'
import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { isProperty, newEntityId, pickText, type EntityId } from '../core/model'
import { amountNode, CURRENCIES, dateNode, dateTimeNode, me, REMINDERS, reminderNode, timeNode, toDateInput, toDateTimeInput, toTimeInput, type Currency, type SpecialNode } from '../core/special'
import type { NodeText, Slot, StackItem } from '../core/stack'
import { BUILT_IN, repeatSlot, slotFor, slotOf, toTemplateItems, VOCABULARY, type Template } from '../core/templates'
import { runAction, templateActions } from '../state/actions'
import {
  addValue, closeSheet, currentLabel, deleteTemplate, fill, herePlace, pushSpecial, saveTemplate, settledNode, show, useStore,
} from '../state/store'
import { Label, Mark } from './Entity'
import { useLang, useT, useTexts } from './hooks'
import { Segments } from './SearchPanel'
import { Sheet } from './Sheet'
import { useSearch } from './useSearch'

/* ---------- Choosing a template ---------- */
export function TemplatesSheet() {
  const t = useT()
  const lang = useLang()
  const saved = useStore((s) => s.templates)
  const canSave = useStore((s) => s.items.length > 0 && s.status === 'online')
  const [confirming, setConfirming] = useState<string | null>(null)
  const byId = new Map(templateActions(saved).map((a) => [a.id, a]))
  const row = (tpl: Template, removable: boolean) => {
    const name = pickText(tpl.name, lang)!
    return (
      <li key={tpl.id}>
        <button data-nav onClick={() => runAction(byId.get(`template:${tpl.id}`)!)}>
          <span className="action-icon" data-tone="template"><LayoutTemplate /></span><span className="clip">{name}</span>
        </button>
        {removable && (confirming === tpl.id
          ? <button className="confirm" onClick={() => void deleteTemplate(tpl.id)}>{t('template.confirm')}</button>
          : <button className="icon-button" aria-label={t('template.delete', name)} onClick={() => setConfirming(tpl.id)}><Trash2 /></button>)}
      </li>
    )
  }
  return (
    <Sheet title={t('action.templates')}>
      <div className="sheet-scroll">
        <button className="button" data-tone="template" onClick={() => useStore.setState({ sheet: 'import' })}><ScanText />{t('action.importDocument')}</button>
        {saved.length > 0 && <><h3>{t('template.mine')}</h3><ul className="template-list">{saved.map((x) => row(x, true))}</ul></>}
        <h3>{t('template.builtIn')}</h3>
        <ul className="template-list">{BUILT_IN.map((x) => row(x, false))}</ul>
      </div>
      {canSave && <button className="button" data-tone="template" onClick={() => useStore.setState({ sheet: 'saveTemplate' })}><Plus />{t('action.saveTemplate')}</button>}
    </Sheet>
  )
}

/* ---------- Completing the stack ---------- */
type Filled = { entity: EntityId; draft?: NodeText } | undefined
interface FieldProps {
  slot: Slot
  value: Filled
  focus: boolean
}

export function AutoDescription({ value, onChange, preview }: { value: boolean; onChange: (v: boolean) => void; preview?: string }) {
  const t = useT()
  return (
    <div className="auto-description">
      <label className="check"><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /><span>{t('form.auto')}<small>{t('form.autoHint')}</small></span></label>
      {value && preview && <p className="notice">{preview}</p>}
    </div>
  )
}

function TextField({ slot, value, focus, labelId }: FieldProps & { labelId: string }) {
  const t = useT()
  const lang = useLang()
  const update = (label: string, description: string, auto = shownAuto) =>
    fill(slot.key, label.trim() ? { entity: slot.node ?? value?.entity ?? newEntityId('node'), draft: { label, description, lang, ...(slot.file && { file: slot.file }), ...(!auto && { auto: false as const }) } } : undefined, `text/${slot.key}`)
  const [pendingAuto, setPendingAuto] = useState(true)
  const shownAuto = value?.draft ? value.draft.auto !== false : pendingAuto
  // A description typed before the name waits here until there is a node to hold it.
  const [pending, setPending] = useState('')
  const description = value?.draft?.description ?? pending
  return (
    <>
      <input aria-labelledby={labelId} autoFocus={focus} value={value?.draft?.label ?? ''} autoComplete="off" enterKeyHint="next"
        onChange={(e) => {
          if (!e.target.value.trim()) {
            setPending(description)
            setPendingAuto(shownAuto)
          }
          update(e.target.value, description)
        }} />
      {slot.long && (
        <>
        <textarea aria-label={t('slots.details')} placeholder={t('slots.details')} rows={3} value={description}
          onChange={(e) => {
            setPending(e.target.value)
            if (value) update(value.draft?.label ?? '', e.target.value)
          }} />
        <AutoDescription value={shownAuto} onChange={(auto) => {
          setPendingAuto(auto)
          if (value) update(value.draft?.label ?? '', description, auto)
        }} />
        </>
      )}
    </>
  )
}

const inputOf = (draft: NodeText | undefined, length: number) => draft?.value?.text.slice(0, length) ?? ''
/** Text of the date inputs from the node id, which stays true even when the node existed already. */
const dateInputOf = (id: EntityId | undefined) => id?.match(/^N[dt](\d{4})(\d\d)(\d\d)(?:(\d\d)(\d\d))?$/)
function DateField({ slot, value, focus, labelId }: FieldProps & { labelId: string }) {
  const m = dateInputOf(value?.entity)
  const time = slot.type === 'dateTime'
  const text = m ? `${m[1]}-${m[2]}-${m[3]}${time && m[4] ? `T${m[4]}:${m[5]}` : ''}` : ''
  return (
    <input type={time ? 'datetime-local' : 'date'} aria-labelledby={labelId} autoFocus={focus} value={text}
      onChange={(e) => {
        const node = time ? dateTimeNode(e.target.value) : dateNode(e.target.value)
        // While a date is typed on a keyboard it is briefly incomplete: only a real clear empties the slot.
        if (node) fill(slot.key, { entity: node.id, draft: node.text }, `date/${slot.key}`)
        else if (!e.target.value && !e.target.validity.badInput) fill(slot.key, undefined, `date/${slot.key}`)
      }} />
  )
}

function TimeField({ slot, value, focus, labelId }: FieldProps & { labelId: string }) {
  const m = value?.entity.match(/^Nh(\d\d)(\d\d)$/)
  return (
    <input type="time" aria-labelledby={labelId} autoFocus={focus} value={m ? `${m[1]}:${m[2]}` : ''}
      onChange={(e) => {
        const node = timeNode(e.target.value)
        if (node) fill(slot.key, { entity: node.id, draft: node.text }, `date/${slot.key}`)
        else if (!e.target.value && !e.target.validity.badInput) fill(slot.key, undefined, `date/${slot.key}`)
      }} />
  )
}

/** The usual delays, and the current one when it is another. */
function ReminderField({ slot, value, focus, labelId }: FieldProps & { labelId: string }) {
  const t = useT()
  const lang = useLang()
  const current = value?.entity.match(/^Nr(\d+)$/)?.[1]
  const choices = [...new Set([...REMINDERS, ...(current ? [Number(current)] : [])])].sort((a, b) => a - b)
  return (
    <select aria-labelledby={labelId} autoFocus={focus} value={current ?? ''} onChange={(e) => {
      const node = e.target.value ? reminderNode(Number(e.target.value)) : undefined
      fill(slot.key, node && { entity: node.id, draft: node.text })
    }}>
      <option value="">{t(slot.optional ? 'reminders.none' : 'slots.choose')}</option>
      {choices.map((m) => <option key={m} value={m}>{reminderNode(m).text.labels![lang]}</option>)}
    </select>
  )
}

function CurrencySelect({ value, onChange }: { value: Currency; onChange: (c: Currency) => void }) {
  const t = useT()
  return (
    <select aria-label={t('slots.currency')} value={value} onChange={(e) => onChange(e.target.value as Currency)}>
      {Object.entries(CURRENCIES).map(([code, c]) => <option key={code} value={code}>{c.symbol}</option>)}
    </select>
  )
}
function AmountField({ slot, value, focus, labelId }: FieldProps & { labelId: string }) {
  const m = value?.entity.match(/^Na(\d+)(\d\d)([a-z]{3})$/)
  const [text, setText] = useState(m ? `${m[1]}${m[2] === '00' ? '' : `.${m[2]}`}` : inputOf(value?.draft, 20))
  const [currency, setCurrency] = useState<Currency>((m?.[3].toUpperCase() as Currency) ?? 'EUR')
  const update = (nextText: string, nextCurrency: Currency) => {
    setText(nextText)
    setCurrency(nextCurrency)
    const node = amountNode(nextText, nextCurrency)
    if (node || value) fill(slot.key, node && { entity: node.id, draft: node.text }, `amount/${slot.key}`)
  }
  return (
    <div className="amount">
      <input inputMode="decimal" aria-labelledby={labelId} autoFocus={focus} value={text} placeholder="0" autoComplete="off" onChange={(e) => update(e.target.value, currency)} />
      <CurrencySelect value={currency} onChange={(c) => update(text, c)} />
    </div>
  )
}

function Result({ id, onPick }: { id: EntityId; onPick: () => void }) {
  const { label, description } = useTexts(id)
  return (
    <li><button className="row-main" onClick={onPick}><Mark id={id} />
      <span className="row-text"><span className="row-label">{label}</span><span className="row-description">{description}</span></span>
    </button></li>
  )
}

/** Search inside the form: one tap chooses. Unlike the search panel, the choice stays visible and easy to change. */
function EntityField({ slot, value, focus, labelId }: FieldProps & { labelId: string }) {
  const t = useT()
  const lang = useLang()
  const [searching, setSearching] = useState(focus)
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (searching) input.current?.focus()
  }, [searching])
  const pick = (node: Filled) => {
    fill(slot.key, node)
    setSearching(false)
    setText('')
  }
  const pickSpecial = async (node: SpecialNode | undefined) => {
    if (node) pick(await settledNode(node))
  }
  if (value && !searching) {
    return (
      <div className="chosen">
        <button className="row-main" aria-labelledby={labelId} onClick={() => setSearching(true)}><Mark id={value.entity} /><span className="row-label"><Label id={value.entity} /></span></button>
        <button className="icon-button" aria-label={t('slots.clear')} title={t('slots.clear')} onClick={() => fill(slot.key)}><X /></button>
      </div>
    )
  }
  const property = slot.type === 'property'
  return (
    <>
      {(!property || slot.options) && (
        <div className="chips">
          {(slot.options ?? slot.suggestions)?.map((id) => <button key={id} className="chip" onClick={() => pick({ entity: id })}><Label id={id} /></button>)}
          {!property && !slot.options && (
            <>
              <button className="chip" onClick={() => void pickSpecial(me())}><UserRound />{t('slots.me')}</button>
              <button className="chip" onClick={() => void herePlace().then(pickSpecial)}><MapPin />{t('slots.here')}</button>
            </>
          )}
        </div>
      )}
      <div className="search-field">
        <Search aria-hidden />
        <input ref={input} type="search" autoComplete="off" aria-labelledby={labelId} placeholder={t('slots.choose')} value={text}
          onFocus={() => setSearching(true)} onChange={(e) => setText(e.target.value)} />
      </div>
      {searching && text.trim() && (
        <Results text={text} property={property} onPick={(entity, draft) => pick({ entity, draft })}
          onCreate={() => pick({ entity: newEntityId(property ? 'property' : 'node'), draft: { label: text.trim(), description: '', lang } })} />
      )}
    </>
  )
}
function Results({ text, property, onPick, onCreate }: {
  text: string
  property: boolean
  onPick: (id: EntityId, draft?: NodeText) => void
  onCreate: () => void
}) {
  const t = useT()
  const { groups, loading, error } = useSearch(text, property ? 'properties' : 'nodes')
  const items = useStore((s) => s.items)
  // A node prepared elsewhere in the stack must stay the same new node.
  const draftOf = (id: EntityId) => items.flatMap((i) => (i.kind === 'entity' && i.entity === id && i.draft ? [i.draft] : []))[0]
  return (
    <ul className="results">
      <li><button className="row-main create" onClick={onCreate}><Plus /><span className="row-label">{t('slots.create', text.trim())}</span></button></li>
      {groups.flatMap((g) => g.ids).slice(0, 8).map((id) => <Result key={id} id={id} onPick={() => onPick(id, draftOf(id))} />)}
      {loading && <li className="muted hint" role="status">{t('search.loading')}</li>}
      {!loading && error && <li className="muted hint">{t('search.failed', error)}</li>}
    </ul>
  )
}

function Field(props: FieldProps) {
  const t = useT()
  const lang = useLang()
  const labelId = useId()
  const { slot, value } = props
  const repeatable = useStore((s) => !!slot.many && !!value && isLastOfFamily(s.items, slot.key) && !!repeatSlot(s.items, slot.key))
  const Input = slot.type === 'new' ? TextField : slot.type === 'amount' ? AmountField : slot.type === 'reminder' ? ReminderField : slot.type === 'time' ? TimeField : slot.type === 'entity' || slot.type === 'property' ? EntityField : DateField
  return (
    <div className="field">
      <span className="field-label" id={labelId}>{pickText(slot.name, lang)}{slot.optional && <small>{t('slot.optional')}</small>}{slot.uncertain && <small className="uncertain">{t('import.uncertain')}</small>}</span>
      <Input {...props} labelId={labelId} />
      {repeatable && <button className="chip" onClick={() => addValue(slot.key)}><Plus />{t('slots.addAnother')}</button>}
    </div>
  )
}
const family = (key: string) => key.split('+')[0]
const isLastOfFamily = (items: StackItem[], key: string) =>
  items.flatMap((i) => slotOf(i)?.key ?? []).findLast((k) => family(k) === family(key)) === key

export function SlotsSheet() {
  const t = useT()
  const lang = useLang()
  const { items, slotFocus } = useStore()
  const fields = new Map<string, { slot: Slot; value: Filled }>()
  for (const i of items) {
    const slot = slotOf(i)
    if (slot && !fields.has(slot.key)) fields.set(slot.key, { slot, value: i.kind === 'entity' ? { entity: i.entity, draft: i.draft } : undefined })
  }
  // The field to type in first; decided once, so that filling a field does not move the focus.
  const [first] = useState(() => slotFocus ?? [...fields].find(([, f]) => !f.value && f.slot.type === 'new')?.[0])
  return (
    <Sheet title={t('slots.title')} className="slots">
      <div className="sheet-scroll fields">
        {[...fields].map(([key, f], i, all) => {
          const group = pickText(f.slot.group, lang)
          return (
            <Fragment key={key}>
              {group && group !== pickText(all[i - 1]?.[1].slot.group, lang) && <h3>{group}</h3>}
              <Field {...f} focus={key === first} />
            </Fragment>
          )
        })}
        {!fields.size && <p className="muted">{t('slots.none')}</p>}
      </div>
      <SlotStatus />
      {/* Only the stack panel writes to the graph: the form never applies anything. */}
      <p className="muted slots-note">{t('slots.notApplied')}</p>
      <button className="button" data-primary onClick={() => show('stack')}>{t('slots.done')}</button>
    </Sheet>
  )
}
/** Missing fields are visible in the form: only other problems need words, and "to fill in" stays discreet. */
function SlotStatus() {
  const t = useT()
  const lang = useLang()
  const { check, checkError } = useStore()
  if (checkError) return <p className="notice" data-tone="error" role="status">{t('stack.checkFailed', checkError)}</p>
  if (!check?.error) return null
  const { error } = check
  return error.slot
    ? <p className="muted" role="status">{t('error.emptySlot', pickText(error.slot.name, lang)!)}</p>
    : <p className="notice" data-tone="error" role="status">{t(`error.${error.code}`, ...(error.count !== undefined ? [error.count] : (error.about ?? []).map(currentLabel)))}</p>
}

/* ---------- Pushing any date or amount ---------- */
export function ValueSheet() {
  const t = useT()
  const [type, setType] = useState<'date' | 'time' | 'dateTime' | 'amount'>('date')
  const [time, setTime] = useState(() => toTimeInput(new Date()))
  const [date, setDate] = useState(() => toDateInput(new Date()))
  const [dateTime, setDateTime] = useState(() => toDateTimeInput(new Date()))
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState<Currency>('EUR')
  const node = type === 'date' ? dateNode(date) : type === 'time' ? timeNode(time) : type === 'dateTime' ? dateTimeNode(dateTime) : amountNode(amount, currency)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!node) return
    closeSheet()
    void pushSpecial(node)
  }
  return (
    <Sheet title={t('value.title')}>
      <form className="node-form" onSubmit={submit}>
        <Segments value={type} onChange={setType} options={[['date', 'value.date'], ['time', 'value.time'], ['dateTime', 'value.dateTime'], ['amount', 'value.amount']]} />
        {type === 'date' && <input type="date" aria-label={t('value.date')} value={date} onChange={(e) => setDate(e.target.value)} />}
        {type === 'time' && <input type="time" aria-label={t('value.time')} value={time} onChange={(e) => setTime(e.target.value)} />}
        {type === 'dateTime' && <input type="datetime-local" aria-label={t('value.dateTime')} value={dateTime} onChange={(e) => setDateTime(e.target.value)} />}
        {type === 'amount' && (
          <div className="amount">
            <input autoFocus inputMode="decimal" placeholder="0" aria-label={t('value.amount')} value={amount} onChange={(e) => setAmount(e.target.value)} />
            <CurrencySelect value={currency} onChange={setCurrency} />
          </div>
        )}
        <button className="button" data-primary disabled={!node}><ListPlus />{t('entity.push')}</button>
      </form>
    </Sheet>
  )
}

/* ---------- Saving the stack as a template ---------- */
export function SaveTemplateSheet() {
  const t = useT()
  const lang = useLang()
  const templates = useStore((s) => s.templates)
  const [items] = useState(() => useStore.getState().items)
  const entities = [...new Map(items.flatMap((i) => (i.kind === 'entity' ? [[i.entity, i] as const] : []))).values()]
  const [asked, setAsked] = useState(() => new Set(entities
    // What was new or dated this time will most likely differ the next one.
    .filter((i) => i.slot || /^N[dt]\d+$/.test(i.entity) || (i.draft && !(i.entity in VOCABULARY) && !i.draft.value && i.entity !== 'Nme' && !isProperty(i.entity)))
    .map((i) => i.entity)))
  const [name, setName] = useState('')
  const exists = templates.some((x) => Object.values(x.name).includes(name.trim()))
  const toggle = (id: EntityId) => setAsked((old) => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const slots = new Map(entities.filter((i) => asked.has(i.entity)).map((i) => [i.entity, slotFor(i, currentLabel(i.entity), lang)]))
    closeSheet()
    void saveTemplate(name.trim(), toTemplateItems(items, slots))
  }
  return (
    <Sheet title={t('action.saveTemplate')}>
      <form className="node-form template-form" onSubmit={submit}>
        <label>{t('template.name')}<input autoFocus required value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" enterKeyHint="done" /></label>
        {entities.length > 0 && (
          <fieldset>
            <legend>{t('template.ask')}<small>{t('template.askHint')}</small></legend>
            {entities.map((i) => (
              <label key={i.entity} className="check"><input type="checkbox" checked={asked.has(i.entity)} onChange={() => toggle(i.entity)} /><Mark id={i.entity} /><span><Label id={i.entity} /></span></label>
            ))}
          </fieldset>
        )}
        <button className="button" data-primary disabled={!name.trim()}>{t(exists ? 'template.replace' : 'template.save')}</button>
      </form>
    </Sheet>
  )
}
