import { scanned, type Scanned } from '../core/sources'

export type ScanError = 'insecure' | 'denied' | 'missing' | 'failed'
const errorOf = (e: unknown): ScanError => {
  const name = e instanceof Error ? e.name : ''
  return name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'failed'
}

/** The reader weighs about 1 MB: loaded on the first scan, from this site. */
async function loadReader() {
  const [{ prepareZXingModule, readBarcodes }, { default: wasm }] = await Promise.all([import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url')])
  await prepareZXingModule({ overrides: { locateFile: () => new URL(wasm, document.baseURI).href }, fireImmediately: true })
  return (image: ImageData) => readBarcodes(image, { formats: ['EANUPC'], tryHarder: true, maxNumberOfSymbols: 1 })
}

const PAUSE = 120
/** Films until a product code is read twice in a row. The pictures never leave the device. */
export async function scan(video: HTMLVideoElement, signal: AbortSignal): Promise<Scanned | ScanError | undefined> {
  if (!navigator.mediaDevices) return 'insecure'
  let stream: MediaStream | undefined
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } })
    if (signal.aborted) return undefined
    video.srcObject = stream
    const [read] = await Promise.all([loadReader(), video.play()])
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    let last = ''
    while (!signal.aborted) {
      const { videoWidth: width, videoHeight: height } = video
      if (width && height) {
        Object.assign(context.canvas, { width, height })
        context.drawImage(video, 0, 0)
        const text = (await read(context.getImageData(0, 0, width, height)))[0]?.text ?? ''
        const found = scanned(text)
        if (found && text === last) return signal.aborted ? undefined : found
        last = text
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE))
    }
    return undefined
  } catch (e) {
    return signal.aborted ? undefined : errorOf(e)
  } finally {
    stream?.getTracks().forEach((track) => track.stop())
  }
}
