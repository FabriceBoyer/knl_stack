export interface Term {
  type: 'uri' | 'literal' | 'bnode' | 'typed-literal'
  value: string
  'xml:lang'?: string
  datatype?: string
}
export type Row = Record<string, Term | undefined>

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** The two operations needed from a graph server, so tests can plug an in-memory store. */
export interface SparqlClient {
  select(query: string): Promise<Row[]>
  update(update: string): Promise<void>
}

/**
 * Accepts "localhost:9050", "https://host/path" or a same-origin path such as "/db".
 * Bare addresses use HTTP on the local machine and HTTPS elsewhere.
 */
export function normalizeServerUrl(input: string): string {
  const url = input.trim().replace(/\/+$/, '')
  if (!url || url.startsWith('/') || /^https?:\/\//i.test(url)) return url
  const local = /^(localhost|127\.|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url)
  return `${local ? 'http' : 'https'}://${url}`
}

export function httpClient(baseUrl: string): SparqlClient {
  const base = normalizeServerUrl(baseUrl)
  async function post(path: string, type: string, body: string) {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': type, Accept: 'application/sparql-results+json' },
      body,
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) throw new HttpError(res.status, (await res.text()).slice(0, 300) || res.statusText)
    return res
  }
  return {
    async select(query) {
      const res = await post('/query', 'application/sparql-query', query)
      return (await res.json()).results.bindings
    },
    async update(update) {
      await post('/update', 'application/sparql-update', update)
    },
  }
}
