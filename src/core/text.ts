import { fold, type EntityId, type Lang } from './model'
import { amountNode, dateNode, me, timeNode, toDateInput, type Currency, type SpecialNode } from './special'
import type { NodeText } from './stack'

export interface Span {
  start: number
  end: number
}
/** A piece of the text that stands for an entity. */
export interface Mark extends Span {
  entity: EntityId
  draft?: NodeText
}
/** A piece of the text that can be converted right away. */
export interface Hint extends Span {
  ids: EntityId[]
  value?: SpecialNode
}

/** Words to touch. An address stays whole; "l'" and "qu'" are apart from the word they introduce. */
export function wordsOf(text: string): Span[] {
  return [...text.matchAll(/https?:\/\/\S+|[^\s@]+@[^\s@]+\.\p{L}+|aujourd['’]hui|\p{L}+['’](?=\p{L})|[\p{L}\p{N}]+(?:[-_.,:/](?=[\p{L}\p{N}])[\p{L}\p{N}]+)*|[€$£]/giu)]
    .map((m) => ({ start: m.index, end: m.index + m[0].length }))
}

const MONTHS = ['janvier january jan', 'fevrier february fev feb', 'mars march mar', 'avril april avr apr', 'mai may', 'juin june jun', 'juillet july juil jul', 'aout august aug', 'septembre september sept sep', 'octobre october oct', 'novembre november nov', 'decembre december dec'].map((m) => m.split(' '))
const DAYS: Record<string, number> = { 'aujourd\'hui': 0, today: 0, demain: 1, tomorrow: 1, hier: -1, yesterday: -1 }
const CURRENCY: Record<string, Currency> = { '€': 'EUR', eur: 'EUR', euro: 'EUR', euros: 'EUR', $: 'USD', usd: 'USD', dollar: 'USD', dollars: 'USD', '£': 'GBP', gbp: 'GBP', chf: 'CHF' }
const pad = (n: number | string) => String(n).padStart(2, '0')

/** Date, time, amount or "me", as people write them. */
export function valueIn(phrase: string, lang: Lang, now = new Date()): SpecialNode | undefined {
  const form = fold(phrase).replaceAll('’', '\'').replace(/\s+/g, ' ')
  // "1,250" is a thousand in English, and nothing certain in French.
  const x = lang === 'en' ? form.replace(/(\d),(?=\d{3}\b)/g, '$1') : form
  if (['moi', 'je', 'me', 'i', 'j\''].includes(x)) return me()
  if (Object.hasOwn(DAYS, x)) return dateNode(toDateInput(new Date(now.getFullYear(), now.getMonth(), now.getDate() + DAYS[x])))
  let m = x.match(/^(\d{4})-(\d\d)-(\d\d)$/)
  if (m) return dateNode(x)
  m = x.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d\d)$/)
  // Day first, as everywhere but in the United States: the choice shows its full date anyway.
  if (m) return dateNode(`${m[3].length === 2 ? '20' : ''}${m[3]}-${pad(m[2])}-${pad(m[1])}`)
  m = x.match(/^(\d{1,2})(?:er|st|nd|rd|th)? ([a-z]+)\.?(?: (\d{4}))?$/) ?? undefined!
  const english = x.match(/^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?,?(?: (\d{4}))?$/)
  const [day, name, year] = m ? [m[1], m[2], m[3]] : english ? [english[2], english[1], english[3]] : []
  if (day) {
    const month = MONTHS.findIndex((names) => names.includes(name!)) + 1
    if (month) return dateNode(`${year ?? now.getFullYear()}-${pad(month)}-${pad(day)}`)
  }
  m = x.match(/^(\d{1,2}) ?(?:h|:) ?(\d\d)?$/)
  if (m && (m[2] || x.includes('h'))) return timeNode(`${pad(m[1])}:${m[2] ?? '00'}`)
  m = x.match(/^([$£€])? ?(\d[\d ]*(?:[.,]\d{1,2})?) ?([a-z$£€]+)?$/)
  const currency = m && CURRENCY[m[1] ?? m[3] ?? '']
  if (m && currency) return amountNode(m[2].replaceAll(' ', ''), currency)
  return undefined
}

const LONGEST = 6
/** Names already known and values, the longest first, so that one touch takes the whole name. */
export function hintsIn(text: string, names: Map<string, EntityId[]>, lang: Lang, now = new Date()): Hint[] {
  const words = wordsOf(text)
  const hints: Hint[] = []
  for (let i = 0; i < words.length; i++) {
    for (let n = Math.min(LONGEST, words.length - i); n > 0; n--) {
      const span = { start: words[i].start, end: words[i + n - 1].end }
      const phrase = text.slice(span.start, span.end)
      if (phrase.includes('\n')) continue
      const ids = names.get(nameForm(phrase)) ?? []
      const value = valueIn(phrase, lang, now)
      if (!ids.length && !value) continue
      hints.push({ ...span, ids, value })
      i += n - 1
      break
    }
  }
  return hints
}
export const nameForm = (name: string) => fold(name).replaceAll('’', '\'').replace(/\s+/g, ' ')

/** Marks follow their words when the text around them is edited; those that were edited are dropped. */
export function moveMarks<T extends Span>(before: string, after: string, marks: T[]): T[] {
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) head++
  let tail = 0
  while (tail < before.length - head && tail < after.length - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++
  const shift = after.length - before.length
  return marks.flatMap((m) => (m.end <= head ? [m] : m.start >= before.length - tail ? [{ ...m, start: m.start + shift, end: m.end + shift }] : []))
}

/** Touching the next word extends the choice, touching an end of it shortens it, elsewhere starts again. */
export function touchWord(words: Span[], chosen: Span | undefined, touched: Span): Span | undefined {
  if (!chosen) return touched
  const inside = words.filter((w) => w.start >= chosen.start && w.end <= chosen.end)
  const at = words.findIndex((w) => w.start === touched.start)
  if (inside.some((w) => w.start === touched.start)) {
    if (inside.length === 1) return undefined
    if (touched.start === chosen.start) return { start: inside[1].start, end: chosen.end }
    if (touched.end === chosen.end) return { start: chosen.start, end: inside.at(-2)!.end }
    return touched
  }
  if (words[at + 1]?.start === chosen.start) return { start: touched.start, end: chosen.end }
  if (words[at - 1]?.end === chosen.end) return { start: chosen.start, end: touched.end }
  return touched
}
