import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { restrictToVerticalAxis } from '@dnd-kit/modifiers'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Copy, GripVertical, LayoutTemplate, ListChecks, ScanText, SquareDashed, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { isProperty, pickText, type EntityId } from '../core/model'
import { entitiesOf, expectsOperation, type StackError, type StackItem, type Step } from '../core/stack'
import type { Key } from '../i18n'
import { action, isEnabled } from '../state/actions'
import { deleteNodes, duplicateItem, openSlots, removeItem, replaceItems, useStore } from '../state/store'
import { EntityDetails, Justifications, Mark } from './Entity'
import { arrowNavigation, useLabels, useLang, useT, useTexts } from './hooks'
import { Segments } from './SearchPanel'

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

/** Dates and amounts that go with the deleted nodes. */
function ClearedText({ ids }: { ids: EntityId[] }) {
  const t = useT()
  return <li>{t('stack.unused', useLabels(ids).join(', '))}</li>
}

/** Nodes that would stay without any link: one touch deletes them too. */
function IsolatedNodes({ ids }: { ids: EntityId[] }) {
  const t = useT()
  const labels = useLabels(ids)
  return (
    <div className="notice isolated" role="group" aria-label={t('stack.isolated')}>
      <p>{t('stack.isolated')}</p>
      <div className="chips">
        {ids.map((id, i) => <button key={id} className="chip" aria-label={t('stack.deleteToo', labels[i])} onClick={() => deleteNodes([id])}><Trash2 aria-hidden /><span className="clip">{labels[i]}</span></button>)}
        {ids.length > 1 && <button className="chip" onClick={() => deleteNodes(ids)}><Trash2 aria-hidden />{t('stack.deleteAllToo')}</button>}
      </div>
    </div>
  )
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
  const kind = item.kind === 'entity' && isProperty(item.entity) ? 'property' : item.kind
  return (
    <li
      ref={setNodeRef} className="row stack-row" data-kind={kind} data-invalid={invalid || undefined} data-dragging={isDragging || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onMouseDown={listeners?.onMouseDown as never} onTouchStart={listeners?.onTouchStart as never}
    >
      <div className="stack-line">
        <button ref={setActivatorNodeRef} className="handle" {...attributes} onKeyDown={listeners?.onKeyDown as never} aria-label={t('stack.drag')}><GripVertical /></button>
        <button className="row-main" data-nav aria-expanded={item.kind === 'slot' ? undefined : open} onClick={item.kind === 'slot' ? () => openSlots(item.slot.key) : onToggle}>
          {item.kind === 'entity' ? <EntityTitle item={item} /> : item.kind === 'statement' ? <StatementTitle item={item} /> : item.kind === 'slot' ? <SlotTitle item={item} /> : <OpTitle item={item} />}
        </button>
        <button className="icon-button" aria-label={t('stack.remove')} title={t('stack.remove')} onClick={() => removeItem(item.id)}><X /></button>
      </div>
      {open && (
        <div className="row-body">
          {item.kind === 'entity' && <EntityDetails id={item.entity} />}
          {item.kind === 'statement' && <Justifications ids={item.statement.justifications} />}
          <button className="chip" onClick={() => {
            onToggle()
            duplicateItem(item)
          }}><Copy aria-hidden />{t('stack.duplicate')}</button>
        </div>
      )}
    </li>
  )
}

function ActionButton({ id, short, tone, primary, disabled }: { id: string; short: Key; tone?: string; primary?: boolean; disabled?: boolean }) {
  const t = useT()
  const a = action(id)
  return (
    <button className="tile" data-tone={tone ?? a.category} data-primary={primary || undefined} disabled={disabled || !isEnabled(a)} title={t(a.label)} onClick={a.run}>
      <a.icon aria-hidden /><span>{t(short)}</span>
    </button>
  )
}

type GroupId = 'add' | 'ops' | 'arrange'
/** The same order as the work itself: put items, use them in operations, then tidy up. */
const GROUPS: { id: GroupId; tone: string; tiles: [string, Key][] }[] = [
  {
    id: 'add', tone: 'stack', tiles: [
      ['showSearch', 'short.search'], ['create', 'short.create'], ['addSelection', 'short.addSelection'], ['templates', 'short.templates'], ['showApplied', 'history.restack'],
      ['pushMe', 'slots.me'], ['pushToday', 'calendar.today'], ['pushNow', 'short.pushNow'], ['pushHere', 'short.pushHere'], ['pushValue', 'short.pushValue'],
    ],
  },
  {
    id: 'ops', tone: 'stackable', tiles: [
      ['addLink', 'short.addLink'], ['removeLink', 'short.removeLink'], ['addJustification', 'short.addJustification'], ['editNode', 'short.editNode'], ['deleteNode', 'short.deleteNode'],
      ['addFavorite', 'short.addFavorite'], ['removeFavorite', 'short.removeFavorite'],
    ],
  },
  {
    id: 'arrange', tone: 'tool', tiles: [
      ['duplicateLast', 'short.duplicateLast'], ['swapLast', 'short.swapLast'], ['restoreLast', 'short.restoreLast'], ['fillSlots', 'short.fillSlots'], ['saveTemplate', 'short.saveTemplate'],
    ],
  },
]

/** One group at a time on a small screen, all of them on a large one. */
function StackActions({ canApply }: { canApply: boolean }) {
  const t = useT()
  const ready = useStore((s) => expectsOperation(s.items))
  const [group, setGroup] = useState<GroupId>(ready ? 'ops' : 'add')
  // Follows the stack when the next move changes; a group chosen by hand stays until then.
  const [followed, setFollowed] = useState(ready)
  if (followed !== ready) {
    setFollowed(ready)
    setGroup(ready ? 'ops' : 'add')
  }
  return (
    <>
      <div className="stack-groups">
        <Segments value={group} onChange={setGroup} label={t('stack.operations')} options={GROUPS.map((g) => [g.id, `stack.group.${g.id}`] as const)} />
        {GROUPS.map((g) => (
          <section key={g.id} data-shown={g.id === group || undefined} aria-label={t(`stack.group.${g.id}`)}>
            <h4>{t(`stack.group.${g.id}`)}</h4>
            <div className="tiles">{g.tiles.map(([id, short]) => <ActionButton key={id} id={id} short={short} tone={g.tone} />)}</div>
          </section>
        ))}
      </div>
      <div className="tiles stack-bar" role="group" aria-label={t('panel.stack')}>
        <ActionButton id="undo" short="action.undo" tone="tool" />
        <ActionButton id="redo" short="action.redo" tone="tool" />
        <ActionButton id="removeLast" short="short.removeLast" tone="tool" />
        <ActionButton id="clear" short="short.clear" tone="tool" />
        <ActionButton id="apply" short="short.apply" primary disabled={!canApply} />
      </div>
    </>
  )
}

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
            <button className="button" data-tone="template" onClick={action('importDocument').run}><ScanText />{t('action.importDocument')}</button>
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
              : check && <><strong>{t('stack.ready')}</strong><ul>{check.steps.map((s, i) => <StepText key={i} step={s} />)}{check.cleared.length > 0 && <ClearedText ids={check.cleared} />}</ul></>}
          </div>
        )}
        {!problem && !!check?.isolated.length && <IsolatedNodes ids={check.isolated} />}
        {slots > 0 && (
          <button className="button" data-tone="template" onClick={() => openSlots()}><ListChecks />{t('slots.fillCount', slots)}</button>
        )}
        <StackActions canApply={!problem && !!check && busy === null} />
      </div>
    </>
  )
}
