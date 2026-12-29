import { checkReading, documentItems, filePath, nameKey, namesIn, READING_SCHEMA, readingPrompt, readingRequest, type Found, type Reading } from '../core/document'
import { isProperty, isWikidata, type EntityId, type Summary } from '../core/model'
import { normalizeServerUrl } from '../core/sparql'
import type { StoredFile } from '../core/stack'
import { translator } from '../i18n'
import type { Settings } from './settings'
import { lang, messageOf, notify, pushPrepared, repository, useStore, wikidata } from './store'

/** Types that Claude reads as they are, with the extension of the stored file. */
const TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }
export const ACCEPTED = Object.keys(TYPES).join(',')
export const MAX_SIZE = 25e6
const MODEL = 'claude-opus-5-6'

/** Address of the relay; when the graph goes through the Docker site ("…/db"), it is there too. */
function relayUrl(path: string): string {
  const { relay, server } = useStore.getState().settings
  const base = relay.trim() ? normalizeServerUrl(relay) : normalizeServerUrl(server).match(/^(.*)\/db$/)?.[1] ?? ''
  return `${base}/relay/${path}`
}
/** With a user and a password on this device, ownCloud is asked directly, without the relay. */
export const isDirect = ({ cloudUser, cloudPassword }: Settings) => !!cloudUser && !!cloudPassword

/** Where a file is, and what to send to be let in. */
function fileAccess(path: string): { url: string; headers: Record<string, string> } {
  const { settings } = useStore.getState()
  if (!isDirect(settings)) return { url: relayUrl(`files/${path}`), headers: {} }
  const folder = settings.cloudFolder.split('/').filter(Boolean).map(encodeURIComponent).join('/')
  const login = new TextEncoder().encode(`${settings.cloudUser}:${settings.cloudPassword}`)
  return {
    url: `${normalizeServerUrl(settings.cloudUrl)}/remote.php/webdav/${folder}/${path}`,
    headers: { Authorization: `Basic ${btoa(String.fromCharCode(...login))}` },
  }
}
const t: ReturnType<typeof translator> = (key, ...args) => translator(lang())(key, ...args)
export const fileUrl = (path: string) => fileAccess(path).url

export interface ImportAccess {
  claude: boolean
  files: boolean
}
/** What can be used, with the keys of this device first and the relay for the rest. */
export async function importAccess(): Promise<ImportAccess> {
  const { settings } = useStore.getState()
  const own = { claude: !!settings.claudeKey, files: isDirect(settings) }
  if (own.claude && own.files) return own
  try {
    const res = await fetch(relayUrl('status'), { signal: AbortSignal.timeout(8000) })
    const { claude, files } = await res.json()
    return { claude: own.claude || (res.ok && claude === true), files: own.files || (res.ok && files === true) }
  } catch {
    return own
  }
}

export interface Picked {
  file: File
  hash: string
  entity: EntityId
  /** The very same file was imported before. */
  known: boolean
}
export type PickError = 'type' | 'size' | 'insecure'

/** The id of a document comes from its content: the same file twice is the same node. */
export async function pickFile(file: File): Promise<Picked | PickError> {
  if (!TYPES[file.type]) return 'type'
  if (file.size > MAX_SIZE) return 'size'
  if (!crypto.subtle) return 'insecure'
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))
  const hash = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
  const entity = `Nf${hash.slice(0, 24)}`
  return { file, hash, entity, known: (await repository().summaries([entity])).length > 0 }
}

const toBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve((reader.result as string).replace(/^[^,]*,/, ''))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})
/** A phone photo is far larger than what is read: a smaller copy is sent, the original is stored. */
async function shrink(file: File, longest = 2400): Promise<Blob> {
  const image = await createImageBitmap(file)
  const scale = Math.min(1, longest / Math.max(image.width, image.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) })
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image'))), 'image/jpeg', 0.9))
}

export async function readDocument(file: File, signal: AbortSignal): Promise<Reading> {
  // Loaded on first use only: most visits import nothing.
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const { claudeKey } = useStore.getState().settings
  const client = new Anthropic({
    // The key is the user's own, typed on this device; otherwise the relay puts its key in place of this word.
    ...(claudeKey ? { apiKey: claudeKey } : { apiKey: 'relay', baseURL: new URL(relayUrl('claude'), location.href).href }),
    dangerouslyAllowBrowser: true, maxRetries: 1,
  })
  const pdf = file.type === 'application/pdf'
  const data = await toBase64(pdf ? file : await shrink(file))
  const message = await client.beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: READING_SCHEMA } },
    system: readingPrompt(lang()),
    messages: [{
      role: 'user',
      content: [
        pdf ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
          : { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
        { type: 'text', text: 'Extract the information from this document.' },
      ],
    }],
  }, { signal }).finalMessage()
  if (message.stop_reason !== 'end_turn') throw new Error(`Claude: ${message.stop_reason}`)
  const answer = message.content.findLast((b) => b.type === 'text')
  return checkReading(JSON.parse(answer?.text ?? 'null'))
}

/** The request to copy into the Claude app, and whether the file must be attached there too. */
export async function prepareRequest(file: File, withNames: boolean): Promise<{ request: string; attach: boolean }> {
  const [text, names] = await Promise.all([
    // A PDF that cannot be opened here can still be attached there.
    file.type === 'application/pdf' ? import('./pdf').then((m) => m.pdfText(file)).catch(() => '') : '',
    withNames ? within(repository().names(), []) : [],
  ])
  // A few characters are only the marks of a scanner.
  const useful = text.length > 40 ? text : ''
  return { request: readingRequest(lang(), useful, names), attach: !useful }
}

const within = <T>(work: Promise<T>, fallback: T, delay = 8000) =>
  Promise.race([work.catch(() => fallback), new Promise<T>((resolve) => setTimeout(() => resolve(fallback), delay))])

/** An exact name of the personal graph is chosen, or one of Wikidata for organisations and things; the rest is only suggested. */
async function findAll(reading: Reading): Promise<Map<string, Found>> {
  const names = [...namesIn(reading)]
  return new Map(await Promise.all(names.map(async ([name, open]): Promise<[string, Found]> => {
    const key = nameKey(name)
    const longest = key.split(' ').sort((a, b) => b.length - a.length)[0] || name
    const same = (s: Summary) => Object.values(s.labels).some((l) => nameKey(l) === key)
    // Neither dates and other values, nor documents.
    const usable = (id: EntityId) => !isProperty(id) && !/^N(d\d{8}|h\d{4}|t\d{12}|r\d+|a\d+[a-z]{3}|g\d+|f[0-9a-f]{24})$/.test(id)
    const [mine, public_] = await Promise.all([
      within(repository().search(longest).then((ids) => repository().summaries(ids.filter(usable))), []),
      open ? within(wikidata.search(name, lang()), []) : [],
    ])
    const others = public_.filter((s) => isWikidata(s.id) && usable(s.id))
    const found = mine.find(same) ?? others.find(same)
    const suggestions = [...new Set([...mine, ...others].map((s) => s.id))].filter((id) => id !== found?.id).slice(0, 4)
    return [name, { entity: found?.id, suggestions }]
  })))
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const { url, headers } = fileAccess(path)
  try {
    // Without the cookies of a session open in ownCloud, which would ask for more than a password.
    return await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(180_000), ...init, headers: { ...headers, ...init.headers } })
  } catch (e) {
    // The browser does not say more when a site does not allow this one.
    throw e instanceof TypeError ? new Error(t('import.unreachable', new URL(url, location.href).host, location.origin)) : e
  }
}
async function send(path: string, method: 'PUT' | 'MKCOL', body?: Blob, type?: string) {
  const res = await request(path, { method, body, headers: type ? { 'Content-Type': type } : {} })
  // "Method not allowed" on a folder means that it exists.
  if (res.status === 401) throw new Error(t('import.denied'))
  if (!res.ok && !(method === 'MKCOL' && res.status === 405)) throw new Error(`ownCloud: HTTP ${res.status}`)
}
/** Also a way to check the address and the password: creates the main folder if needed. */
export const checkFiles = () => send('', 'MKCOL')

/** Shows a file that needs the password: a plain link could not send it. */
export async function openFile({ path }: StoredFile) {
  // Opened at once: after the download, the browser would take it for an unwanted window.
  const tab = window.open('', '_blank')
  try {
    const res = await request(path)
    if (!res.ok) throw new Error(`ownCloud: HTTP ${res.status}`)
    // The type comes from the name, among those that run nothing.
    const type = Object.keys(TYPES).find((k) => path.endsWith(`.${TYPES[k]}`))
    if (!type) throw new Error(t('import.problem.type'))
    const url = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }))
    if (tab) tab.location.href = url
    setTimeout(() => URL.revokeObjectURL(url), 600_000)
  } catch (e) {
    tab?.close()
    notify(t('import.failed', messageOf(e)))
  }
}

async function store({ file, hash }: Picked, reading: Reading): Promise<StoredFile> {
  const path = filePath(reading.title, reading.facts.find((f) => f.name === 'date')?.value, hash, TYPES[file.type])
  await checkFiles()
  await send(`${path.split('/')[0]}/`, 'MKCOL')
  await send(path, 'PUT', file, file.type)
  return { path, type: file.type }
}

/** Stores the file, then adds everything to the stack; nothing is written to the graph. */
export async function stackDocument(picked: Picked, reading: Reading) {
  const [file, found] = await Promise.all([store(picked, reading), findAll(reading)])
  await pushPrepared(documentItems(reading, picked.entity, file, (name) => found.get(name), lang()))
}
export const emptyReading = (file: File): Reading => ({
  kind: 'other', title: file.name.replace(/\.\w+$/, ''), details: '', facts: [], subjects: [], warnings: [],
})
