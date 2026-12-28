import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { restrictToVerticalAxis } from '@dnd-kit/modifiers'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, LayoutTemplate, ListChecks, SquareDashed, X } from 'lucide-react'
import { useState } from 'react'
import { isProperty, pickText } from '../core/model'
import { entitiesOf, type StackError, type StackItem, type Step } from '../core/stack'
import type { Key } from '../i18n'
import { action, isEnabled } from '../state/actions'
import { openSlots, removeItem, replaceItems, useStore } from '../state/store'
import { EntityDetails, Justifications, Mark } from './Entity'
import { arrowNavigation, useLabels, useLang, useT, useTexts } from './hooks'

function ErrorText({ error }: { error: StackError }) {
  const t = useT()
  const labels = useLabels(error.about ?? [])
  const lang = useLang()
  if (error.slot) return <>{t('error.emptySlot', pickText(error.slot.name, lang) ?? '')}</>
  return <>{t(`error.${error.code}`, ...(error.count !== undefined ? [error.count] : labels))}</>
}

/** The operation as a sentence, so that the effect of "Apply" is clear before it runs. */
function StepText({ step }: { step: Step }) {
  const t = useT()
  const labels = useLabels(entitiesOf(step))
  return <li>{t(`step.${step.type}`, ...labels, ...(step.type === 'editNode' ? [step.text.label] : []))}</li>
}

function SlotTitle({ item }: { item: StackItem & { kind: 'slot' } }) {
  const t = useT()
  const lang = useLang()
  return (
    <>
      <SquareDashed aria-hidden />
      <span className="row-text">
        <span className="row-label">{pickText(item.slot.name, lang)}</span>
        <span className="row-description">{t(item.slot.optional ? 'slot.optional' : 'slot.empty')}</span>
      </span>
    </>
  )
}
function EntityTitle({ item }: { item: StackItem & { kind: 'entity' } }) {
  const t = useT()
  const lang = useLang()
  const { label, description } = useTexts(item.entity)
  return (
    <>
      <Mark id={item.entity} />
      <span className="row-text">
        {item.slot ? <span className="row-property">{pickText(item.slot.name, lang)}</span>
          : isProperty(item.entity) && <span className="row-property">{t('entity.property')}</span>}
        <span className="row-label">{label}</span>
        <span className="row-description">{item.draft ? t('entity.draft') : description}</span>
      </span>
    </>
  )
}
function StatementTitle({ item }: { item: StackItem & { kind: 'statement' } }) {
  const t = useT()
  const { s, p, o } = item.statement
  const labels = useLabels([s, p, o])
  return (
    <span className="row-text">
      <span className="row-property">{t('stack.link')}</span>
      <span className="row-label">{labels.join(' → ')}</span>
    </span>
  )
}
function OpTitle({ item }: { item: StackItem & { kind: 'op' } }) {
  const t = useT()
  const a = action(item.op)
  return (
    <>
      <a.icon aria-hidden />
      <span className="row-text"><span className="row-label">{item.op === 'editNode' ? t('op.editNode', item.text!.label) : t(a.label)}</span></span>
    </>
  )
}

function StackRow({ item, invalid, open, onToggle }: { item: StackItem; invalid: boolean; open: boolean; onToggle: () => void }) {
  const t = useT()
  const { setNodeRef, setActivatorNodeRef, listeners, attributes, transform, transition, isDragging } = useSortable({ id: item.id })
  const expandable = item.kind === 'entity' || (item.kind === 'statement' && item.statement.justifications.length > 0)
  const kind = item.kind === 'entity' && isProperty(item.entity) ? 'property' : item.kind
  return (
    <li
      ref={setNodeRef} className="row stack-row" data-kind={kind} data-invalid={invalid || undefined} data-dragging={isDragging || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onMouseDown={listeners?.onMouseDown as never} onTouchStart={listeners?.onTouchStart as never}
    >
      <div className="stack-line">
        <button ref={setActivatorNodeRef} className="handle" {...attributes} onKeyDown={listeners?.onKeyDown as never} aria-label={t('stack.drag')}><GripVertical /></button>
        <button className="row-main" data-nav aria-expanded={expandable ? open : undefined} onClick={item.kind === 'slot' ? () => openSlots(item.slot.key) : expandable ? onToggle : undefined}>
          {item.kind === 'entity' ? <EntityTitle item={item} /> : item.kind === 'statement' ? <StatementTitle item={item} /> : item.kind === 'slot' ? <SlotTitle item={item} /> : <OpTitle item={item} />}
        </button>
        <button className="icon-button" aria-label={t('stack.remove')} title={t('stack.remove')} onClick={() => removeItem(item.id)}><X /></button>
      </div>
      {open && item.kind === 'entity' && <div className="row-body"><EntityDetails id={item.entity} /></div>}
      {open && item.kind === 'statement' && <div className="row-body"><Justifications ids={item.statement.justifications} /></div>}
    </li>
  )
}

function ActionButton({ id, short, primary, disabled }: { id: string; short: Key; primary?: boolean; disabled?: boolean }) {
  const t = useT()
  const a = action(id)
  return (
    <button className="tile" data-tone={a.category} data-primary={primary || undefined} disabled={disabled || !isEnabled(a)} title={t(a.label)} onClick={a.run}>
      <a.icon aria-hidden /><span>{t(short)}</span>
    </button>
  )
}

/** Every operation of the stack, most used first: the first rows show without scrolling. */
const TILES: [string, Key][] = [
  ['clear', 'short.clear'], ['removeLast', 'short.removeLast'], ['restoreLast', 'short.restoreLast'],
  ['addLink', 'short.addLink'], ['removeLink', 'short.removeLink'], ['addJustification', 'short.addJustification'], ['showSearch', 'short.search'],
  ['editNode', 'short.editNode'], ['deleteNode', 'short.deleteNode'], ['undo', 'action.undo'], ['redo', 'action.redo'],
  ['addFavorite', 'short.addFavorite'], ['removeFavorite', 'short.removeFavorite'], ['duplicateLast', 'short.duplicateLast'], ['swapLast', 'short.swapLast'],
  ['addSelection', 'short.addSelection'], ['create', 'short.create'], ['templates', 'short.templates'], ['saveTemplate', 'short.saveTemplate'],
  ['pushMe', 'slots.me'], ['pushToday', 'calendar.today'], ['pushNow', 'short.pushNow'], ['pushHere', 'short.pushHere'], ['pushValue', 'short.pushValue'],
]

export function StackPanel() {
  const t = useT()
  const { items, check, checkError, busy } = useStore()
  const [open, setOpen] = useState<string | null>(null)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Long press, so that scrolling the list and swiping between panels keep working.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  // The stack grows upwards: the last item is displayed first.
  const shown = items.toReversed()
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const index = (id: unknown) => items.findIndex((i) => i.id === id)
    replaceItems(arrayMove(items, index(active.id), index(over.id)))
  }
  const slots = new Set(items.flatMap((i) => (i.kind === 'slot' ? [i.slot.key] : []))).size
  const error = check?.error
  const problem = !!error || !!checkError

  return (
    <>
      <div className="panel-scroll stack-scroll" onKeyDown={arrowNavigation}>
        {items.length === 0 ? (
          <div className="empty">
            <h3>{t('stack.empty')}</h3>
            <p className="muted">{t('stack.emptyHint')}</p>
            <button className="button" data-tone="template" onClick={action('templates').run}><LayoutTemplate />{t('action.templates')}</button>
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={onDragEnd}>
            <SortableContext items={shown.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <ol className="rows stack-rows" aria-label={t('panel.stack')} reversed>
                {shown.map((i) => (
                  <StackRow key={i.id} item={i} invalid={error?.item === i.id} open={open === i.id} onToggle={() => setOpen(open === i.id ? null : i.id)} />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        )}
      </div>
      <div className="panel-foot stack-foot">
        {items.length > 0 && (
          <div className="notice" role="status" data-tone={problem ? 'error' : check ? 'ok' : undefined}>
            {error ? <ErrorText error={error} />
              : checkError ? t('stack.checkFailed', checkError)
              : busy ? t(busy === 'applying' ? 'stack.applying' : 'stack.checking')
              : check && <><strong>{t('stack.ready')}</strong><ul>{check.steps.map((s, i) => <StepText key={i} step={s} />)}</ul></>}
          </div>
        )}
        {slots > 0 && (
          <button className="button" data-tone="template" onClick={() => openSlots()}><ListChecks />{t('slots.fillCount', slots)}</button>
        )}
        <div className="tiles" role="group" aria-label={t('stack.operations')}>
          <ActionButton id="apply" short="short.apply" primary disabled={problem || !check || busy !== null} />
          {TILES.map(([id, short]) => <ActionButton key={id} id={id} short={short} />)}
        </div>
      </div>
    </>
  )
}
