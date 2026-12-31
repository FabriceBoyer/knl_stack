import { fold, isProperty, pickText, type EntityId, type Lang, type Statement, type Texts } from './model'
import { ME } from './special'
import { VOCABULARY } from './templates'

export type Column = 's' | 'p' | 'o'
export type SortKey = Column | 'added'
/** Texts of a node are shown as triples too, with one of these in place of a property. */
export type TextProperty = 'name' | 'description'

export interface TableRow {
  key: string
  s: EntityId
  p: EntityId | TextProperty
  /** Entity, or the text itself. */
  o: string
  statement?: Statement
  /** ISO date and time. */
  added?: string
}
export interface GraphTable {
  rows: TableRow[]
  /** Nodes without any link, one row each. */
  isolated: TableRow[]
  names: Map<EntityId, Texts>
  /** Typed values of dates, amounts…: they sort better than their names. */
  values: Map<EntityId, string>
}
export interface OwnNode {
  id: EntityId
  added?: string
  descriptions: Texts
}

/** Everything the user added: links, descriptions, and the names of the nodes that have neither. */
export function buildTable(
  statements: Statement[], added: Map<string, string>, nodes: OwnNode[], names: Map<EntityId, Texts>, values: Map<EntityId, string>,
): GraphTable {
  const used = new Set(statements.flatMap((s) => [s.s, s.p, s.o, ...s.justifications]))
  const rows: TableRow[] = statements.map((s) => ({ key: s.id, s: s.s, p: s.p, o: s.o, statement: s, added: added.get(s.id) }))
  const isolated: TableRow[] = []
  for (const n of nodes) {
    if (!isProperty(n.id) && !used.has(n.id) && n.id !== ME) {
      const text = pickText(n.descriptions, 'fr')
      isolated.push({ key: `${n.id} alone`, s: n.id, p: text ? 'description' : 'name', o: text ?? pickText(names.get(n.id), 'fr') ?? n.id, added: n.added })
    }
    // Dates, amounts and the vocabulary of the templates are written by the application.
    if (values.has(n.id) || n.id in VOCABULARY) continue
    const texts = Object.entries(n.descriptions)
    for (const [lang, text] of texts) rows.push({ key: `${n.id} ${lang}`, s: n.id, p: 'description', o: text, added: n.added })
    if (!texts.length && !used.has(n.id)) rows.push({ key: `${n.id} name`, s: n.id, p: 'name', o: pickText(names.get(n.id), 'fr') ?? n.id, added: n.added })
  }
  return { rows, isolated, names, values }
}

export interface TableQuery {
  text: string
  filters: Partial<Record<Column, string>>
  sort: SortKey
  down: boolean
}
export type NameOf = (id: string) => string

/** Rows that match every word and every filter, in order. */
export function queryTable(table: GraphTable, q: TableQuery, nameOf: NameOf, lang: Lang): TableRow[] {
  const words = fold(q.text).split(/\s+/).filter(Boolean)
  const matches = (r: TableRow) => {
    if ((Object.entries(q.filters) as [Column, string][]).some(([c, v]) => r[c] !== v)) return false
    if (!words.length) return true
    const all = fold([r.s, r.p, r.o, ...(r.statement?.justifications ?? [])].flatMap((id) => [id, nameOf(id), ...Object.values(table.names.get(id) ?? {})]).join(' '))
    return words.every((w) => all.includes(w))
  }
  const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' })
  const keys = new Map<string, string>()
  const keyOf = (id: string) => {
    if (!keys.has(id)) keys.set(id, table.values.get(id) ?? nameOf(id))
    return keys.get(id)!
  }
  // Two nodes may share a name: their ids keep the rows of each one together.
  const by = (c: Column) => (a: TableRow, b: TableRow) => (a[c] === b[c] ? 0 : collator.compare(keyOf(a[c]), keyOf(b[c])) || (a[c] < b[c] ? -1 : 1))
  const time = (r: TableRow) => (r.added ? Date.parse(r.added) : 0)
  const main = q.sort === 'added' ? (a: TableRow, b: TableRow) => time(a) - time(b) : by(q.sort)
  const rest = (['s', 'p', 'o'] as Column[]).filter((c) => c !== q.sort).map(by)
  return table.rows.filter(matches).sort((a, b) => {
    const first = main(a, b)
    if (first) return q.down ? -first : first
    for (const compare of rest) {
      const next = compare(a, b)
      if (next) return next
    }
    return 0
  })
}

/** Length of each run of equal cells in the sorted column, at its first row; 0 for the rows it covers. */
export function runs(rows: TableRow[], sort: SortKey): number[] {
  const spans = rows.map(() => 1)
  if (sort === 'added') return spans
  for (let i = rows.length - 1; i > 0; i--) {
    if (rows[i][sort] !== rows[i - 1][sort]) continue
    spans[i - 1] += spans[i]
    spans[i] = 0
  }
  return spans
}

/** For a spreadsheet: names first, then ids. */
export function toCsv(rows: TableRow[], nameOf: NameOf, header: string[]): string {
  const cell = (v: string) => (/[",;\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)
  const lines = rows.map((r) => [nameOf(r.s), nameOf(r.p), r.statement ? nameOf(r.o) : r.o, r.s, r.p, r.statement ? r.o : '', r.added ?? ''])
  return [header, ...lines].map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n'
}
