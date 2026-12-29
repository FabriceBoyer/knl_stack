import { ChevronDown, ChevronRight, Footprints, Lightbulb, Repeat, UserRound, UserRoundPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { EntityId } from '../core/model'
import { readPerson, type PersonFact, type PersonItem } from '../core/people'
import { ME } from '../core/special'
import { BUILT_IN } from '../core/templates'
import { applyTemplate, repository, select, show, useStore } from '../state/store'
import { Label, Mark } from './Entity'
import { arrowNavigation, useFormat, useLabels, useLang, usePersonal, useT, useTexts } from './hooks'
import { SearchField } from './SearchPanel'
import { useLocalMatches } from './useSearch'

const start = (id: string, values?: Record<string, EntityId>) => void applyTemplate(BUILT_IN.find((x) => x.id === id)!, new Date(), values)
const openPerson = (person: EntityId | null) => show('views', { view: 'people', person })

export function PeoplePanel() {
  const person = useStore((s) => s.person)
  return person ? <Person key={person} id={person} /> : <People />
}

const HUMAN = ['P31']
/** "Me" has a name even before its node exists. */
function useName(id: EntityId) {
  const t = useT()
  const known = useStore((s) => !!s.summaries[id])
  const texts = useTexts(id, HUMAN)
  return id === ME && !known ? { label: t('slots.me'), description: '', own: '', known } : { ...texts, known }
}

function People() {
  const t = useT()
  const lang = useLang()
  const [text, setText] = useState('')
  const people = usePersonal('views', () => repository().people())
  const all = people.data ?? [ME]
  const names = new Map(useLabels(all).map((name, i) => [all[i], name]))
  const found = useLocalMatches(all, text)
  const others = found.filter((id) => id !== ME).sort((a, b) => names.get(a)!.localeCompare(names.get(b)!, lang))
  const shown = [...(found.includes(ME) || !text.trim() ? [ME] : []), ...others]
  return (
    <>
      <div className="panel-top">
        <SearchField value={text} onChange={setText} label={t('people.search')} placeholder={t('people.search')} />
        {people.error && <p className="notice" data-tone="error">{t('people.failed', people.error)}</p>}
      </div>
      <div className="panel-scroll" onKeyDown={arrowNavigation}>
        <ul className="rows" aria-label={t('view.people')}>{shown.map((id) => <PersonRow key={id} id={id} />)}</ul>
        {!shown.length && <p className="muted hint">{t('search.none', text.trim())}</p>}
        {!people.loading && !people.error && all.length === 1 && <p className="muted hint">{t('people.none')}</p>}
      </div>
      <div className="panel-foot">
        <button className="button" data-tone="template" onClick={() => start('person')}><UserRoundPlus />{t('people.create')}</button>
      </div>
    </>
  )
}

function PersonRow({ id }: { id: EntityId }) {
  const { label, description } = useName(id)
  return (
    <li className="row person-row">
      <button className="row-main" data-nav onClick={() => openPerson(id)}>
        {id === ME ? <UserRound aria-hidden /> : <Mark id={id} />}
        <span className="row-text">
          <span className="row-label">{label}</span>
          {description && <span className="row-description">{description}</span>}
        </span>
        <ChevronRight aria-hidden />
      </button>
    </li>
  )
}

function Person({ id }: { id: EntityId }) {
  const t = useT()
  const { label, own: description, known } = useName(id)
  const links = usePersonal('views', () => repository().around(id))
  const page = useMemo(() => readPerson(id, links.data ?? []), [id, links.data])
  const empty = !page.facts.length && !page.groups.length
  const other = id === ME ? undefined : id
  return (
    <>
      <div className="panel-top person-head">
        <button className="person-name" disabled={!known} title={t('entity.select')} onClick={() => select(id)}>
          <strong>{label}</strong>
          {description && <span className="muted">{description}</span>}
        </button>
        <button className="person-change" onClick={() => openPerson(null)}>{t('people.change')}<ChevronDown aria-hidden /></button>
      </div>
      <div className="panel-scroll person" onKeyDown={arrowNavigation}>
        {links.error && <p className="notice" data-tone="error">{t('people.failed', links.error)}</p>}
        {page.facts.length > 0 && <dl className="person-facts">{page.facts.map((f) => <Fact key={f.property} fact={f} />)}</dl>}
        {page.groups.map((g) => <Group key={g.name} title={t(`people.${g.name}`)} items={g.items} />)}
        {empty && !links.error && <p className="muted hint">{t(links.loading ? 'entity.loading' : other ? 'people.empty' : 'people.emptyMe')}</p>}
      </div>
      <div className="panel-foot foot-row">
        <button className="button" data-tone="template" onClick={() => start('idea', other ? { author: other } : undefined)}><Lightbulb />{t('people.newIdea')}</button>
        <button className="button" data-tone="template" onClick={() => start('activity', other ? { who: other } : undefined)}><Footprints />{t('people.newActivity')}</button>
      </div>
    </>
  )
}

function Fact({ fact }: { fact: PersonFact }) {
  return (
    <div className="fact">
      <dt><Label id={fact.property} /></dt>
      <dd>{fact.targets.map((o) => <button key={o} className="chip" onClick={() => select(o)}><Mark id={o} /><span><Label id={o} /></span></button>)}</dd>
    </div>
  )
}

const FIRST_ROWS = 5
function Group({ title, items }: { title: string; items: PersonItem[] }) {
  const t = useT()
  const [limit, setLimit] = useState(FIRST_ROWS)
  return (
    <section>
      <h3>{title} <span className="muted">{items.length}</span></h3>
      <ul className="rows">{items.slice(0, limit).map((i) => <ItemRow key={i.node} item={i} />)}</ul>
      {items.length > limit && <button className="button" data-nav onClick={() => setLimit(limit + 30)}>{t('selection.more')} ({items.length - limit})</button>}
    </section>
  )
}

/** Already in the title of the group, or in the first line. */
const SHOWN = ['P31', 'P585', 'P580', 'Rstarttime', 'Rduedate', 'Ramount']
/** When and how it concerns the person, then what it is. */
function ItemRow({ item }: { item: PersonItem }) {
  const t = useT()
  const f = useFormat()
  const { label, description } = useTexts(item.node, [...SHOWN, ...item.roles])
  const roles = useLabels(item.roles)
  const amounts = useLabels(item.amounts)
  const day = item.day && `${item.day.getFullYear() === new Date().getFullYear() ? f.short(item.day) : f.date(item.day)}${item.timed ? ` ${f.time(item.day)}` : ''}`
  const info = [...amounts, day && (item.due ? t('people.due', day) : day), ...roles].filter(Boolean).join(' · ')
  return (
    <li className="row person-row">
      <button className="row-main" data-nav onClick={() => select(item.node)}>
        <span className="row-text">
          {info && <span className="row-property">{info}</span>}
          <span className="row-label">{label}</span>
          {description && <span className="row-description">{description}</span>}
        </span>
        {item.period && <Repeat aria-label={t(`calendar.every.${item.period}`)} />}
      </button>
    </li>
  )
}
