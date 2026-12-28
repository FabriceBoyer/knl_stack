import type { Lang } from '../core/model'
import { systemLang } from '../i18n'

export interface Settings {
  server: string
  api: string
  sparql: string
  lang: 'auto' | Lang
  theme: 'auto' | 'light' | 'dark'
}
export const DEFAULTS: Settings = {
  server: 'localhost:9050',
  api: 'https://www.wikidata.org/w/api.php',
  sparql: 'https://query.wikidata.org/sparql',
  lang: 'auto',
  theme: 'auto',
}
const KEY = 'knl-settings'

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}
export const storeSettings = (s: Settings) => localStorage.setItem(KEY, JSON.stringify(s))
export const resolveLang = (s: Settings): Lang => (s.lang === 'auto' ? systemLang() : s.lang)
export const resolveTheme = (s: Settings) =>
  s.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : s.theme

export function applyAppearance(s: Settings) {
  const root = document.documentElement
  root.lang = resolveLang(s)
  if (s.theme === 'auto') delete root.dataset.theme
  else root.dataset.theme = s.theme
}
