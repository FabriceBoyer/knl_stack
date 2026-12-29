import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'

/** Text of a PDF, page after page; empty for a scan, which only holds pictures. */
export async function pdfText(file: Blob): Promise<string> {
  GlobalWorkerOptions.workerPort ??= new Worker(new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' })
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    const pdf = await task.promise
    const pages: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent()
      pages.push(items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim())
    }
    return pages.filter(Boolean).join('\n\n')
  } finally {
    // The worker is shared: only this document is closed.
    await task.destroy()
  }
}
