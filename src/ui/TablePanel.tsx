import { ArrowDown, ArrowUp, FileDown, Funnel, Link2, ListPlus, Target, Trash2, Unlink, X, type LucideIcon } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { isEntityId, pickText } from '../core/model'
import { queryTable, runs, toCsv, type Column, type GraphTable, type SortKey, type TableRow } from '../core/table'
import type { Key } from '../i18n'
import { deleteNodes, download, pushEntity, pushStatement, repository, select } from '../state/store'
import { Mark } from './Entity'
import { useDebounced, useFormat, useLabels, useLang, usePersonal, useT } from './hooks'
import { SearchField } from './SearchPanel'

const PAGE = 100
const COLUMNS: Column[] = ['s', 'p', 'o']
const EMPTY: GraphTable = { rows: [], isolated: [], names: new Map(), values: new Map() }

interface Cell {
  row: TableRow
  column: Column
  /** The cell stands for several rows, so for no link in particular. */
  many: boolean
}

export function TablePanel() {
  const t = useT()
  const lang = useLang()
  const f = useFormat()
  const loaded = usePersonal('views', () => repository().table())
  const all = loaded.data ?? EMPTY
  const [alone, setAlone] = useState(false)
  const table = useMemo(() => (alone ? { ...all, rows: all.isolated } : all), [all, alone])
  const [text, setText] = useState('')
  const [filters, setFilters] = useState<Partial<Record<Column, string>>>({})
  const [sort, setSort] = useState<SortKey>('s')
  const [down, setDown] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const [cell, setCell] = useState<Cell | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const query = useDebounced(text, 150)

  // Names come from the graph itself; the few it lacks are asked to Wikidata.
  const missing = useMemo(() => [...new Set(table.rows.flatMap((r) => [r.s, r.p, r.o]))].filter((id) => isEntityId(id) && !table.names.has(id)), [table])
  const found = useLabels(missing).join('\n')
  const nameOf = useMemo(() => {
    const others = new Map(found.split('\n').map((name, i) => [missing[i], name]))
    return (id: string) => (id === 'name' || id === 'description' ? t(`table.${id}`) : pickText(table.names.get(id), lang) ?? others.get(id) ?? id)
  }, [table, found, missing, lang, t])
  const rows = useMemo(() => queryTable(table, { text: query, filters, sort, down }, nameOf, lang), [table, query, filters, sort, down, nameOf, lang])
  const properties = useMemo(() => {
    const counts = new Map<string, number>()
    for (const r of table.rows) counts.set(r.p, (counts.get(r.p) ?? 0) + 1)
    return [...counts].map(([id, count]) => ({ id, count, name: nameOf(id) })).sort((a, b) => a.name.localeCompare(b.name, lang))
  }, [table, nameOf, lang])
  const shown = rows.slice(0, limit)
  const spans = runs(shown, sort)

  /** Another list starts from its top. */
  const restart = () => {
    setLimit(PAGE)
    setCell(null)
    scroller.current?.scrollTo({ top: 0 })
  }
  const filter = (column: Column, value: string | undefined) => {
    // An undefined value is no filter.
    setFilters((now) => Object.fromEntries(Object.entries({ ...now, [column]: value }).filter(([, v]) => v !== undefined)))
    restart()
  }
  const order = (by: SortKey, reverse = by === 'added') => {
    setSort(by)
    setDown(reverse)
    restart()
  }
  const exportCsv = () => download(
    // The mark at the start tells spreadsheets that accents are in UTF-8.
    new Blob(['\ufeff', toCsv(rows, nameOf, [t('table.s'), t('table.p'), t('table.o'), `${t('table.s')} (id)`, `${t('table.p')} (id)`, `${t('table.o')} (id)`, t('table.added')])], { type: 'text/csv' }),
    'knl-table.csv',
  )
  const heading = (by: SortKey) => (
    <th key={by} scope="col" data-column={by} aria-sort={sort !== by ? undefined : down ? 'descending' : 'ascending'}>
      <button onClick={() => (sort === by ? order(by, !down) : order(by))}>{t(`table.${by}`)}{sort === by && (down ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden />)}</button>
    </th>
  )
  const active = COLUMNS.filter((c) => c !== 'p' && filters[c] !== undefined)
  const narrowed = text.trim() || Object.keys(filters).length > 0
  return (
    <>
      <div className="panel-top">
        <SearchField value={text} onChange={(v) => {
          setText(v)
          restart()
        }} label={t('table.search')} placeholder={t('table.search')} />
        <div className="table-tools">
          <select aria-label={t('table.p')} value={filters.p ?? ''} data-on={filters.p !== undefined || undefined} onChange={(e) => filter('p', e.target.value || undefined)}>
            <option value="">{t('table.allProperties')}</option>
            {properties.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.count})</option>)}
          </select>
          <select aria-label={t('table.sort')} value={sort} onChange={(e) => order(e.target.value as SortKey)}>
            {([...COLUMNS, 'added'] as SortKey[]).map((s) => <option key={s} value={s}>{t('table.sortBy', t(`table.${s}`).toLowerCase())}</option>)}
          </select>
        </div>
        {(active.length > 0 || alone || all.isolated.length > 0) && (
          <div className="chips">
            {(alone || all.isolated.length > 0) && (
              <button className="chip" aria-pressed={alone} onClick={() => {
                setAlone(!alone)
                setFilters({})
                restart()
              }}><Unlink aria-hidden />{t('table.isolated', all.isolated.length)}</button>
            )}
            {active.map((c) => (
              <button key={c} className="chip" aria-label={t('table.unfilter', nameOf(filters[c]!))} onClick={() => filter(c, undefined)}>
                <span className="clip">{t(`table.${c}`)} : {nameOf(filters[c]!)}</span><X aria-hidden />
              </button>
            ))}
          </div>
        )}
        {loaded.error && <p className="notice" data-tone="error">{t('table.failed', loaded.error)}</p>}
      </div>
      <div className="table-scroll" ref={scroller}>
        {rows.length > 0 && (
          <table className="triples">
            <thead><tr>{COLUMNS.map(heading)}{heading('added')}</tr></thead>
            <tbody>
              {shown.map((row, i) => (
                <tr key={row.key} data-start={spans[i] > 0 || undefined}>
                  {COLUMNS.map((column) => {
                    if (column === sort && !spans[i]) return null
                    const value = row[column]
                    const entity = isEntityId(value) && (column !== 'o' || !!row.statement)
                    const span = column === sort ? spans[i] : 1
                    const reasons = column === 'o' ? row.statement?.justifications ?? [] : []
                    return (
                      <td key={column} data-column={column} rowSpan={span > 1 ? span : undefined}>
                        <button aria-pressed={cell?.row.key === row.key && cell.column === column} onClick={() => setCell({ row, column, many: span > 1 })}>
                          {entity && column !== 'p' && <Mark id={value} />}
                          <span>
                            {nameOf(value)}
                            {column === 's' && sort === 'added' && row.added && <small className="added">{f.date(new Date(row.added))}</small>}
                            {reasons.length > 0 && <small>{t('entity.justifiedBy')} {reasons.map(nameOf).join(', ')}</small>}
                          </span>
                        </button>
                      </td>
                    )
                  })}
                  <td data-column="added">{row.added && f.date(new Date(row.added))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows.length > limit && <button className="button" onClick={() => setLimit(limit + 2 * PAGE)}>{t('selection.more')} ({rows.length - limit})</button>}
        {!rows.length && !loaded.error && <p className="muted hint">{t(!loaded.data ? 'entity.loading' : narrowed ? 'table.noMatch' : alone ? 'table.noIsolated' : 'table.none')}</p>}
      </div>
      {cell ? <CellActions cell={cell} alone={alone} name={nameOf(cell.row[cell.column])} onFilter={() => filter(cell.column, cell.row[cell.column])} onClose={() => setCell(null)} /> : (
        <div className="panel-foot table-foot">
          <span className="muted" role="status">{alone ? t('table.countAlone', rows.length) : narrowed ? t('table.countOf', rows.length, table.rows.length) : t('table.count', rows.length)}</span>
          {alone ? <button className="button" data-tone="stackable" disabled={!rows.length} onClick={() => deleteNodes(rows.map((r) => r.s))}><Trash2 />{t('table.deleteAll', rows.length)}</button>
            : <button className="button" data-tone="tool" disabled={!rows.length} onClick={exportCsv}><FileDown />{t('table.export')}</button>}
        </div>
      )}
    </>
  )
}

/** What can be done with the cell that was touched, within reach of the thumb. */
function CellActions({ cell: { row, column, many }, alone, name, onFilter, onClose }: { cell: Cell; alone: boolean; name: string; onFilter: () => void; onClose: () => void }) {
  const t = useT()
  const value = row[column]
  const entity = isEntityId(value) && (column !== 'o' || !!row.statement)
  const tile = (Icon: LucideIcon, tone: string, label: Key, run: () => void, enabled = true) => (
    <button className="tile" data-tone={tone} disabled={!enabled} onClick={run}><Icon /><span>{t(label)}</span></button>
  )
  return (
    <div className="panel-foot">
      <div className="cell-name">
        <strong>{name}</strong>
        <button className="icon-button" aria-label={t('table.close')} title={t('table.close')} onClick={onClose}><X /></button>
      </div>
      <div className="tiles cell-tiles">
        {tile(Target, 'view', 'table.open', () => select(value), entity)}
        {tile(Funnel, 'view', 'table.filter', onFilter)}
        {tile(ListPlus, 'stack', 'entity.push', () => pushEntity(value), entity)}
        {alone ? tile(Trash2, 'stackable', 'short.deleteNode', () => {
          onClose()
          deleteNodes([row.s])
        }) : tile(Link2, 'link', 'table.pushLink', () => pushStatement(row.statement!), !!row.statement && !many)}
      </div>
    </div>
  )
}
