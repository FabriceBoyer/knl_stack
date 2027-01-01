import type { PersonGroup } from '../core/people'
import type { Lang } from '../core/model'
import { systemLang } from '../i18n'

export const PALETTES = ['violet', 'ocean', 'forest', 'terracotta', 'rose', 'graphite'] as const
export type Palette = (typeof PALETTES)[number]

/** Views of the dedicated panel, in the order of its tabs. */
export type PersonBlock = PersonGroup | 'facts'
export const VIEWS = ['calendar', 'journal', 'people', 'table', 'text'] as const
export type View = (typeof VIEWS)[number]

export interface Settings {
  server: string
  /** Address of the relay for documents; empty when it is found from the other addresses. */
  relay: string
  /** Access given on this device, used without the relay. Kept in this browser only: never in the graph. */
  claudeKey: string
  cloudUrl: string
  cloudUser: string
  cloudPassword: string
  cloudFolder: string
  api: string
  sparql: string
  lang: 'auto' | Lang
  theme: 'auto' | 'light' | 'dark'
  palette: Palette
  /** Last view used on this device. */
  view: View
  /** Blocks folded on the page of every person. */
  folded: PersonBlock[]
  /** Last calendar view used on this device. */
  calendar: 'month' | 'week' | 'day' | 'agenda'
}
export const DEFAULTS: Settings = {
  server: 'https://oxigraph.tail100e32.ts.net/',
  relay: '',
  claudeKey: '',
  cloudUrl: 'https://owncloud.tail100e32.ts.net',
  cloudUser: '',
  cloudPassword: '',
  cloudFolder: 'knl',
  api: 'https://www.wikidata.org/w/api.php',
  sparql: 'https://query.wikidata.org/sparql',
  lang: 'auto',
  theme: 'auto',
  palette: 'violet',
  view: 'calendar',
  folded: [],
  calendar: 'month',
}
const KEY = 'knl-settings'

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}
/** Only what differs from the defaults is stored, so that a new default reaches existing users. */
export const storeSettings = (s: Settings) =>
  localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== DEFAULTS[k as keyof Settings]))))
export const resolveLang = (s: Settings): Lang => (s.lang === 'auto' ? systemLang() : s.lang)
export const resolveTheme = (s: Settings) =>
  s.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : s.theme

export function applyAppearance(s: Settings) {
  const root = document.documentElement
  root.lang = resolveLang(s)
  if (s.theme === 'auto') delete root.dataset.theme
  else root.dataset.theme = s.theme
  root.dataset.palette = s.palette
  // The browser's own bar follows the page.
  let bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])')
  if (!bar) {
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove())
    bar = document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }))
  }
  bar.content = getComputedStyle(document.body).backgroundColor
}
