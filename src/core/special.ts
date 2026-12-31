import type { EntityId, Lang } from './model'
import type { NodeText } from './stack'

/**
 * Special nodes have an id computed from their value: asking for "today" twice gives the
 * same node, on every device, so everything about a day can be found from that day.
 */
export interface SpecialNode {
  id: EntityId
  text: NodeText
}
export type Currency = keyof typeof CURRENCIES
export const CURRENCIES = {
  EUR: { unit: 'Q4916', symbol: '€' },
  USD: { unit: 'Q4917', symbol: '$' },
  GBP: { unit: 'Q25224', symbol: '£' },
  CHF: { unit: 'Q25344', symbol: 'CHF' },
} as const

const both = (make: (lang: Lang) => string) => ({ fr: make('fr'), en: make('en') })
const special = (id: EntityId, labels: Record<Lang, string>, descriptions: Record<Lang, string>, value?: NodeText['value']): SpecialNode => ({
  id, text: { label: labels.fr, description: descriptions.fr, lang: 'fr', labels, descriptions, value },
})
const pad = (n: number, size = 2) => String(n).padStart(size, '0')
const locale = (lang: Lang) => (lang === 'fr' ? 'fr-FR' : 'en-GB')

export const ME = 'Nme'
export const me = () =>
  special(ME, { fr: 'Moi', en: 'Me' }, { fr: 'La personne à qui appartient ce graphe', en: 'The person this graph belongs to' })

/** Values of the native date fields: "2026-12-28" and "2026-12-28T14:30", in local time. */
export const toDateInput = (d: Date) => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const toDateTimeInput = (d: Date) => `${toDateInput(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`

export function dateNode(input: string): SpecialNode | undefined {
  if (!/^\d{4}-\d\d-\d\d$/.test(input)) return undefined
  const date = new Date(`${input}T12:00`)
  if (Number.isNaN(date.getTime()) || toDateInput(date) !== input) return undefined
  const format = (lang: Lang) => date.toLocaleDateString(locale(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return special(`Nd${input.replaceAll('-', '')}`, both(format), { fr: `Jour ${input}`, en: `Day ${input}` }, { type: 'date', text: input })
}

/** Time of day alone, "14:30": it goes with a day, so that everything about that day shares its node. */
export const toTimeInput = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
export function timeNode(input: string): SpecialNode | undefined {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input)) return undefined
  return special(`Nh${input.replace(':', '')}`, both(() => input), { fr: 'Heure', en: 'Time' }, { type: 'time', text: `${input}:00` })
}

export function dateTimeNode(input: string): SpecialNode | undefined {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(input)) return undefined
  const date = new Date(input)
  if (Number.isNaN(date.getTime())) return undefined
  const offset = -date.getTimezoneOffset()
  const zone = `${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  const format = (lang: Lang) =>
    date.toLocaleString(locale(lang), { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  return special(
    `Nt${input.replace(/\D/g, '')}`, both(format), { fr: 'Date et heure', en: 'Date and time' },
    { type: 'dateTime', text: `${input}:00${zone}` },
  )
}

export function amountNode(input: string, currency: Currency): SpecialNode | undefined {
  const clean = input.trim().replace(',', '.')
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(clean)) return undefined
  const [whole, cents = ''] = clean.split('.')
  const text = `${Number(whole)}.${cents.padEnd(2, '0')}`
  const format = (lang: Lang) =>
    new Intl.NumberFormat(locale(lang), { style: 'currency', currency, minimumFractionDigits: Number(cents) ? 2 : 0 })
      .format(Number(text)).replace(/[\u00a0\u202f]/g, ' ')
  return special(
    `Na${text.replace('.', '')}${currency.toLowerCase()}`, both(format), { fr: 'Montant', en: 'Amount' },
    { type: 'decimal', text, unit: CURRENCIES[currency].unit },
  )
}

/** Rounded to about ten metres, so that the same place gives the same node. */
export function placeNode(latitude: number, longitude: number): SpecialNode {
  const [lat, lon] = [latitude, longitude].map((n) => (Math.round(n * 1e4) / 1e4).toFixed(4))
  const digits = (n: number, shift: number) => pad(Math.round((n + shift) * 1e4), 7)
  return special(
    `Ng${digits(Number(lat), 90)}${digits(Number(lon), 180)}`, both(() => `${lat}, ${lon}`),
    { fr: 'Position GPS', en: 'GPS position' }, { type: 'point', text: `POINT(${lon} ${lat})` },
  )
}

/** How long before an event to be reminded, in minutes. */
export const REMINDERS = [0, 5, 15, 30, 60, 120, 1440, 10080]
export function reminderNode(minutes: number): SpecialNode {
  const [count, fr, en] = minutes && minutes % 10080 === 0 ? [minutes / 10080, 'semaine', 'week']
    : minutes && minutes % 1440 === 0 ? [minutes / 1440, 'jour', 'day']
      : minutes && minutes % 60 === 0 ? [minutes / 60, 'heure', 'hour'] : [minutes, 'minute', 'minute']
  const s = count > 1 ? 's' : ''
  const labels = minutes ? { fr: `${count} ${fr}${s} avant`, en: `${count} ${en}${s} before` } : { fr: 'au début', en: 'at the start' }
  const text = !minutes ? 'PT0S' : minutes % 1440 === 0 ? `P${minutes / 1440}D` : minutes % 60 === 0 ? `PT${minutes / 60}H` : `PT${minutes}M`
  return special(`Nr${minutes}`, labels, { fr: 'Délai de rappel', en: 'Reminder delay' }, { type: 'duration', text })
}
/** Minutes of "P1D", "PT1H30M"… */
export function durationMinutes(value: string | undefined): number | undefined {
  const m = value?.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:[\d.]+S)?)?$/)
  return m ? Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : undefined
}

/** The special node behind an id, so that a value cleaned up earlier can be written again. */
export function specialNode(id: EntityId): SpecialNode | undefined {
  const digits = id.slice(2)
  const day = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  const time = (at: number) => `${digits.slice(at, at + 2)}:${digits.slice(at + 2, at + 4)}`
  const amount = id.match(/^Na(\d+)(\d\d)([a-z]{3})$/)
  const currency = amount?.[3].toUpperCase() as Currency
  const node = id === ME ? me()
    : /^Nd\d{8}$/.test(id) ? dateNode(day)
      : /^Nh\d{4}$/.test(id) ? timeNode(time(0))
        : /^Nt\d{12}$/.test(id) ? dateTimeNode(`${day}T${time(8)}`)
          : /^Nr\d{1,6}$/.test(id) ? reminderNode(Number(digits))
            : amount && currency in CURRENCIES ? amountNode(`${amount[1]}.${amount[2]}`, currency) : undefined
  return node?.id === id ? node : undefined
}
