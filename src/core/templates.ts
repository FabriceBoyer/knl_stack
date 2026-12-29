import { isProperty, isPersonal, newEntityId, newItemId, pickText, type EntityId, type Lang, type Texts } from './model'
import { dateNode, dateTimeNode, me, ME, timeNode, toDateInput, toDateTimeInput, toTimeInput, type SpecialNode } from './special'
import type { NodeText, Slot, StackItem } from './stack'

/** A stack to complete. Built-in ones have a fixed id; saved ones live in the graph. */
export interface Template {
  id: string
  name: Texts
  items: StackItem[]
}

/* ---------- Vocabulary ---------- */
/** Wikidata has no property or item for these: they are created in the personal graph on first use. */
const own = (id: EntityId, fr: string, en: string, descriptionFr: string, descriptionEn: string): [EntityId, NodeText] => [
  id, { label: fr, description: descriptionFr, lang: 'fr', labels: { fr, en }, descriptions: { fr: descriptionFr, en: descriptionEn } },
]
export const VOCABULARY: Record<EntityId, NodeText> = Object.fromEntries([
  own('Rstarttime', 'heure de début', 'start time', 'heure à laquelle commence l’événement, le jour de sa date', 'time at which the event starts, on its date'),
  own('Rendtime', 'heure de fin', 'end time', 'heure à laquelle se termine l’événement', 'time at which the event ends'),
  own('Rreminder', 'rappel', 'reminder', 'délai avant l’événement auquel prévenir', 'time before the event at which to give notice'),
  own('Rcreditor', 'créancier', 'creditor', 'personne à qui la dette est due', 'person the debt is owed to'),
  own('Rdebtor', 'débiteur', 'debtor', 'personne qui doit rembourser', 'person who must pay back'),
  own('Ramount', 'montant', 'amount', 'somme d’argent concernée', 'sum of money involved'),
  own('Rduedate', 'échéance', 'due date', 'date limite prévue', 'expected deadline'),
  own('Rborrower', 'emprunteur', 'borrower', 'personne qui emprunte', 'person who borrows'),
  own('Rlender', 'prêteur', 'lender', 'personne qui prête', 'person who lends'),
  own('Rborrowed', 'objet emprunté', 'borrowed item', 'ce qui a été prêté', 'what was lent'),
  own('Rrecommendedby', 'recommandé par', 'recommended by', 'personne qui a conseillé cet élément', 'person who suggested it'),
  own('Rissuer', 'émetteur', 'issuer', 'personne ou organisme qui a établi le document', 'person or organisation that made out the document'),
  own('Rprescriber', 'prescripteur', 'prescriber', 'soignant qui a prescrit', 'health professional who prescribed it'),
  own('Rpatient', 'patient', 'patient', 'personne soignée', 'person being treated'),
  own('Rmedicine', 'médicament prescrit', 'prescribed medicine', 'médicament à prendre', 'medicine to take'),
  own('Rmetat', 'rencontré à', 'met at', 'lieu ou événement de la rencontre', 'place or event where we met'),
  own('Njournal', 'note de journal', 'journal entry', 'texte daté sur une journée', 'dated text about a day'),
  own('Nborrowing', 'emprunt', 'borrowing', 'objet ou argent à rendre', 'item or money to give back'),
  own('Nwish', 'envie', 'wish', 'chose à voir, lire, faire ou acheter', 'thing to see, read, do or buy'),
])

/* ---------- Built-in templates ---------- */
const item = {
  slot: (slot: Slot): StackItem => ({ id: '', kind: 'slot', slot }),
  entity: (entity: EntityId): StackItem => ({ id: '', kind: 'entity', entity }),
  link: { id: '', kind: 'op', op: 'addLink' } as StackItem,
}
type Part = EntityId | Slot
const part = (p: Part) => (typeof p === 'string' ? item.entity(p) : item.slot(p))
const template = (id: string, fr: string, en: string, subject: Slot, links: [EntityId, Part][]): Template => ({
  id, name: { fr, en },
  items: links.flatMap(([p, o]) => [part(subject), item.entity(p), part(o), item.link]),
})
const slot = (key: string, type: Slot['type'], fr: string, en: string, more: Partial<Slot> = {}): Slot => ({
  key, type, name: { fr, en }, ...more,
})
const optional = { optional: true }
const who = slot('who', 'entity', 'Participant', 'Participant', { optional: true, many: true })
const place = slot('place', 'entity', 'Lieu', 'Place', optional)
const today = slot('date', 'date', 'Date', 'Date', { auto: true })
/** Day and time are two nodes: the day gathers everything that happens then. */
const startTime = slot('startTime', 'time', 'Heure', 'Time', { auto: true, optional: true })
const subject = slot('subject', 'entity', 'Sujet lié', 'Related subject', { optional: true, many: true })

const reminder = slot('reminder', 'reminder', 'Rappel', 'Reminder', { optional: true, many: true })

export const BUILT_IN: Template[] = [
  template('rdv', 'Rendez-vous simple', 'Simple appointment', slot('node', 'new', 'Rendez-vous', 'Appointment'), [
    ['P31', 'Q2380882'], ['P585', today], ['Rstarttime', startTime], ['Rreminder', reminder],
  ]),
  template('rdvfull', 'Rendez-vous détaillé', 'Detailed appointment', slot('node', 'new', 'Motif', 'Reason', { long: true }), [
    ['P31', 'Q2380882'],
    ['P580', slot('start', 'date', 'Jour', 'Day', { auto: true })],
    ['Rstarttime', startTime],
    ['Rendtime', slot('endTime', 'time', 'Heure de fin', 'End time', optional)],
    ['P582', slot('end', 'date', 'Dernier jour', 'Last day', optional)],
    ['Rreminder', reminder],
    ['P276', place], ['P710', who],
    ['P2257', slot('every', 'entity', 'Récurrence : chaque', 'Repeats every', { optional: true, options: ['Q573', 'Q23387', 'Q5151', 'Q577'] })],
    ['P921', subject],
  ]),
  template('reminder', 'Rappel d’un rendez-vous', 'Appointment reminder', slot('event', 'entity', 'Rendez-vous', 'Appointment'), [
    ['Rreminder', slot('when', 'reminder', 'Rappel', 'Reminder', { many: true })],
  ]),
  template('journal', 'Note de journal', 'Journal entry',
    slot('node', 'new', 'Note', 'Entry', { long: true, prefill: { fr: 'Journal du {date}', en: 'Journal, {date}' } }), [
      ['P31', 'Njournal'], ['P585', today], ['P276', place], ['P921', subject],
    ]),
  template('owed', 'On me doit de l’argent', 'Someone owes me money',
    slot('node', 'new', 'Dette', 'Debt', { long: true, prefill: { fr: 'Dette du {date}', en: 'Debt, {date}' } }), [
      ['P31', 'Q3196867'], ['Rcreditor', ME],
      ['Rdebtor', slot('debtor', 'entity', 'Qui me doit', 'Who owes me')],
      ['Ramount', slot('amount', 'amount', 'Montant', 'Amount')],
      ['P585', today], ['Rduedate', slot('due', 'date', 'Échéance', 'Due date', optional)],
    ]),
  template('borrowed', 'J’ai emprunté quelque chose', 'I borrowed something',
    slot('node', 'new', 'Emprunt', 'Borrowing', { long: true, prefill: { fr: 'Emprunt du {date}', en: 'Borrowing, {date}' } }), [
      ['P31', 'Nborrowing'], ['Rborrower', ME],
      ['Rlender', slot('lender', 'entity', 'À qui', 'From whom')],
      ['Rborrowed', slot('thing', 'entity', 'Objet', 'Item', { optional: true, many: true })],
      ['Ramount', slot('amount', 'amount', 'Argent', 'Money', optional)],
      ['P585', today], ['Rduedate', slot('due', 'date', 'À rendre le', 'Give back on', optional)],
    ]),
  template('idea', 'Idée', 'Idea', slot('node', 'new', 'Idée', 'Idea', { long: true }), [
    ['P31', 'Q131841'], ['P585', today], ['P50', slot('author', 'entity', 'De qui, si ce n’est pas moi', 'Whose, if not mine', optional)], ['P921', subject],
  ]),
  template('activity', 'Activité faite', 'Activity done', slot('node', 'new', 'Activité', 'Activity', { long: true }), [
    ['P31', slot('type', 'entity', 'Type', 'Type', { options: ['Q349', 'Q11424', 'Q7889', 'Q11410', 'Q199657', 'Q6537379', 'Q182832', 'Q1914636'] })],
    ['P585', today],
    ['P921', slot('subject', 'entity', 'Œuvre, jeu ou sujet', 'Work, game or subject', { optional: true, many: true })],
    ['P710', who], ['P276', place],
  ]),
  template('task', 'Tâche à faire', 'Task to do', slot('node', 'new', 'Tâche', 'Task', { long: true }), [
    ['P31', 'Q759676'], ['Rduedate', slot('due', 'date', 'Échéance', 'Due date', optional)], ['P921', subject],
  ]),
  template('person', 'Personne rencontrée', 'Person I met', slot('node', 'new', 'Nom', 'Name', { long: true }), [
    ['P31', 'Q5'],
    ['Rmetat', slot('place', 'entity', 'Rencontré à', 'Met at', optional)],
    ['P1329', slot('phone', 'new', 'Téléphone', 'Phone', optional)],
    ['P968', slot('email', 'new', 'Courriel', 'Email', optional)],
  ]),
  template('expense', 'Dépense', 'Expense', slot('node', 'new', 'Dépense', 'Expense'), [
    ['P31', 'Q779072'], ['Ramount', slot('amount', 'amount', 'Montant', 'Amount')], ['P585', today], ['P276', place],
  ]),
  template('wish', 'À voir, lire ou faire', 'To see, read or do', slot('node', 'entity', 'Quoi', 'What'), [
    ['P31', 'Nwish'], ['Rrecommendedby', slot('by', 'entity', 'Recommandé par', 'Recommended by', optional)],
  ]),
  template('spot', 'Lieu à retenir', 'Place to remember', slot('node', 'new', 'Nom du lieu', 'Place name', { long: true }), [
    ['P31', 'Q17334923'], ['P625', slot('position', 'entity', 'Position', 'Position')],
  ]),
]

/* ---------- Using slots ---------- */
export const slotOf = (i: StackItem): Slot | undefined => (i.kind === 'slot' || i.kind === 'entity' ? i.slot : undefined)

/** Fills every item of the slot, or empties them when nothing is given. */
export const fillSlot = (items: StackItem[], key: string, node?: { entity: EntityId; draft?: NodeText }): StackItem[] =>
  items.map((i) => {
    const slot = slotOf(i)
    if (slot?.key !== key) return i
    return node ? { id: i.id, kind: 'entity', ...node, slot } : { id: i.id, kind: 'slot', slot }
  })

/** Repeats the sentence "subject, property, slot, operation" for one more value; undefined when it is not one. */
export function repeatSlot(items: StackItem[], key: string): StackItem[] | undefined {
  const at = items.findLastIndex((i) => slotOf(i)?.key === key)
  const block = items.slice(at - 2, at + 2)
  const slot = slotOf(items[at])
  if (at < 2 || !slot || block.length < 4 || block[3].kind !== 'op' || block[3].op !== 'addLink') return undefined
  if (block.slice(0, 2).some((i) => i.kind !== 'entity' && i.kind !== 'slot')) return undefined
  const copy = block.map((i, n): StackItem =>
    n === 2 ? { id: newItemId(), kind: 'slot', slot: { ...slot, key: `${key}+${newItemId()}` } } : { ...i, id: newItemId() })
  return [...items.slice(0, at + 2), ...copy, ...items.slice(at + 2)]
}

const node = (n: SpecialNode | undefined) => n && { entity: n.id, draft: n.text }

/** Fresh copy of a template: new ids, dates filled, special nodes ready to be created if needed. */
export function instantiate(template: Template, lang: Lang, at = new Date()): StackItem[] {
  const run = newItemId()
  let items: StackItem[] = structuredClone(template.items).map((i): StackItem => {
    const id = newItemId()
    if (i.kind === 'slot') return { id, kind: 'slot', slot: { ...i.slot, key: `${run}/${i.slot.key}` } }
    if (i.kind === 'entity') {
      const draft = i.draft ?? (i.entity === ME ? me().text : VOCABULARY[i.entity])
      return { ...i, id, draft }
    }
    return { ...i, id }
  })
  for (const slot of new Map(items.flatMap((i) => (i.kind === 'slot' ? [[i.slot.key, i.slot] as const] : []))).values()) {
    const day = dateNode(toDateInput(at))!
    if (slot.auto && slot.type === 'date') items = fillSlot(items, slot.key, node(day))
    if (slot.auto && slot.type === 'time') items = fillSlot(items, slot.key, node(timeNode(toTimeInput(at))))
    if (slot.auto && slot.type === 'dateTime') items = fillSlot(items, slot.key, node(dateTimeNode(toDateTimeInput(at))))
    if (slot.prefill && slot.type === 'new') {
      const label = pickText(slot.prefill, lang)!.replace('{date}', day.text.labels![lang])
      items = fillSlot(items, slot.key, { entity: newEntityId('node'), draft: { label, description: '', lang } })
    }
  }
  return items
}

/**
 * An applied stack, ready to serve again. What it created under a name of its own, such as an
 * appointment, becomes a new node when the first one still exists; everything else is reused.
 */
export function renew(items: StackItem[], exists: (id: EntityId) => boolean): StackItem[] {
  const copies = new Map<EntityId, EntityId>()
  for (const i of items) {
    if (i.kind === 'entity' && i.draft && i.slot?.type === 'new' && exists(i.entity) && !copies.has(i.entity)) {
      copies.set(i.entity, newEntityId('node'))
    }
  }
  const run = newItemId()
  // New slot keys: the same stack may be there twice, and must not be filled as one.
  const slotted = (slot: Slot) => ({ ...slot, key: `${run}/${slot.key}` })
  return items.map((i): StackItem => {
    const id = newItemId()
    if (i.kind === 'slot') return { ...i, id, slot: slotted(i.slot) }
    if (i.kind !== 'entity') return { ...i, id }
    const copy = copies.get(i.entity)
    return { ...i, id, entity: copy ?? i.entity, draft: copy || !exists(i.entity) ? i.draft : undefined, ...(i.slot && { slot: slotted(i.slot) }) }
  })
}

/** Best slot for an entity of the stack that must be asked again each time. */
export function slotFor(i: StackItem & { kind: 'entity' }, label: string, lang: Lang): Slot {
  const key = i.entity.toLowerCase()
  const name = { [lang]: label }
  if (i.slot) return { ...i.slot, key }
  if (/^Nd\d{8}$/.test(i.entity)) return { key, name: { fr: 'Date', en: 'Date' }, type: 'date', auto: true }
  if (/^Nh\d{4}$/.test(i.entity)) return { key, name: { fr: 'Heure', en: 'Time' }, type: 'time', auto: true }
  if (/^Nt\d{12}$/.test(i.entity)) return { key, name: { fr: 'Date et heure', en: 'Date and time' }, type: 'dateTime', auto: true }
  if (/^Nr\d{1,6}$/.test(i.entity)) return { key, name: { fr: 'Rappel', en: 'Reminder' }, type: 'reminder' }
  if (/^Na\d+[a-z]{3}$/.test(i.entity)) return { key, name: { fr: 'Montant', en: 'Amount' }, type: 'amount' }
  if (isProperty(i.entity)) return { key, name, type: 'property' }
  return { key, name, type: i.draft && isPersonal(i.entity) ? 'new' : 'entity' }
}

/** Turns a stack into template items: entities listed in `ask` become slots, the others stay fixed. */
export function toTemplateItems(items: StackItem[], ask: Map<EntityId, Slot>): StackItem[] {
  return items.map((i): StackItem => {
    if (i.kind !== 'entity') return i
    const slot = ask.get(i.entity)
    return slot ? { id: i.id, kind: 'slot', slot } : { id: i.id, kind: 'entity', entity: i.entity, draft: i.draft }
  })
}
