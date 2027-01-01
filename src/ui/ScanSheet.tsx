import { useEffect, useRef, useState } from 'react'
import { scan, type ScanError } from '../state/scanner'
import { searchScanned } from '../state/store'
import { useT } from './hooks'
import { Sheet } from './Sheet'

/** Reads the barcode of a book or a product with the camera, then searches for it. */
export function ScanSheet() {
  const t = useT()
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<ScanError>()
  useEffect(() => {
    const controller = new AbortController()
    void scan(video.current!, controller.signal).then((result) => {
      if (controller.signal.aborted || !result) return
      if (typeof result === 'string') setError(result)
      else searchScanned(result)
    })
    return () => controller.abort()
  }, [])
  return (
    <Sheet title={t('scan.title')}>
      {error ? <p className="notice" data-tone="error" role="alert">{t(`scan.${error}`)}</p> : (
        <>
          <div className="camera"><video ref={video} playsInline muted aria-label={t('scan.camera')} /><i aria-hidden /></div>
          <p className="muted" role="status">{t('scan.hint')}</p>
        </>
      )}
    </Sheet>
  )
}
