import { checkReading, documentItems, filePath, nameKey, namesIn, READING_SCHEMA, readingPrompt, type Found, type Reading } from '../core/document'
import { isProperty, isWikidata, type EntityId, type Summary } from '../core/model'
import { normalizeServerUrl } from '../core/sparql'
import type { StoredFile } from '../core/stack'
import { lang, pushPrepared, repository, useStore, wikidata } from './store'

/** Types that Claude reads as they are, with the extension of the stored file. */
const TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }
export const ACCEPTED = Object.keys(TYPES).join(',')
export const MAX_SIZE = 25e6
const MODEL = 'claude-opus-5-6'

/** Address of the relay; when the graph goes through the Docker site ("…/db"), it is there too. */
export function relayUrl(path: string): string {
  const { relay, server } = useStore.getState().settings
  const base = relay.trim() ? normalizeServerUrl(relay) : normalizeServerUrl(server).match(/^(.*)\/db$/)?.[1] ?? ''
  return `${base}/relay/${path}`
}
export interface RelayStatus {
  claude: boolean
  files: boolean
}
export async function relayStatus(): Promise<RelayStatus | undefined> {
  try {
    const res = await fetch(relayUrl('status'), { signal: AbortSignal.timeout(8000) })
    const { claude, files } = await res.json()
    return res.ok ? { claude: claude === true, files: files === true } : undefined
  } catch {
    return undefined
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
  const base = relayUrl('claude')
  const client = new Anthropic({
    // The relay puts the real key in place of this one.
    apiKey: 'relay', baseURL: new URL(base, location.href).href, dangerouslyAllowBrowser: true, maxRetries: 1,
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

async function send(path: string, method: 'PUT' | 'MKCOL', body?: Blob, type?: string) {
  const res = await fetch(relayUrl(`files/${path}`), { method, body, headers: type ? { 'Content-Type': type } : {}, signal: AbortSignal.timeout(180_000) })
  // "Method not allowed" on a folder means that it exists.
  if (!res.ok && !(method === 'MKCOL' && res.status === 405)) throw new Error(`ownCloud: HTTP ${res.status}`)
}
/** Also a way to check the address and the password: creates the main folder if needed. */
export const checkFiles = () => send('', 'MKCOL')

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
