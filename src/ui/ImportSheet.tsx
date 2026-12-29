import { FileText, FolderCheck, PencilLine, ScanText, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { factName, type Fact, type Reading } from '../core/document'
import { ACCEPTED, emptyReading, pickFile, readDocument, relayStatus, stackDocument, type Picked, type PickError, type RelayStatus } from '../state/importer'
import { messageOf, select, show } from '../state/store'
import { useLang, useT } from './hooks'
import { Sheet } from './Sheet'

function Facts({ facts }: { facts: Fact[] }) {
  const t = useT()
  const lang = useLang()
  if (!facts.length) return null
  return (
    <dl>
      {facts.map((f, i) => (
        <div key={i} className="fact"><dt>{factName(f.name, lang)}</dt><dd>{f.value}{f.uncertain && <small className="uncertain">{t('import.uncertain')}</small>}</dd></div>
      ))}
    </dl>
  )
}

/** Choose a file, have it read, check, then add to the stack. Nothing leaves the device before a button says so. */
export function ImportSheet() {
  const t = useT()
  const [relay, setRelay] = useState<RelayStatus | null>()
  const [picked, setPicked] = useState<Picked>()
  const [problem, setProblem] = useState<PickError>()
  const [reading, setReading] = useState<Reading>()
  const [kept, setKept] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState<'reading' | 'storing'>()
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState('')
  const work = useRef<AbortController>(undefined)
  useEffect(() => {
    void relayStatus().then((s) => setRelay(s ?? null))
    return () => work.current?.abort()
  }, [])
  useEffect(() => {
    if (busy !== 'reading') return
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [busy])

  const choose = async (file: File | undefined) => {
    if (!file) return
    setProblem(undefined)
    setError('')
    try {
      const result = await pickFile(file)
      if (typeof result === 'string') setProblem(result)
      else setPicked(result)
    } catch (e) {
      setError(messageOf(e))
    }
  }
  const read = async () => {
    const controller = new AbortController()
    work.current = controller
    setSeconds(0)
    setBusy('reading')
    setError('')
    try {
      const result = await readDocument(picked!.file, controller.signal)
      setReading(result)
      setKept(new Set(result.subjects.keys()))
    } catch (e) {
      if (!controller.signal.aborted) setError(messageOf(e))
    }
    setBusy(undefined)
  }
  const stack = async (from: Reading) => {
    setBusy('storing')
    setError('')
    try {
      // Opens the completion form, in place of this sheet.
      await stackDocument(picked!, from)
    } catch (e) {
      setError(messageOf(e))
      setBusy(undefined)
    }
  }
  const toggle = (i: number) => setKept((old) => {
    const next = new Set(old)
    if (!next.delete(i)) next.add(i)
    return next
  })

  const body = () => {
    if (relay === undefined) return <p className="muted" role="status">{t('entity.loading')}</p>
    if (!relay?.files) {
      return (
        <>
          <p className="notice">{t(relay ? 'import.noFiles' : 'import.noRelay')}</p>
          <button className="button" onClick={() => show('settings')}>{t('action.showSettings')}</button>
        </>
      )
    }
    if (reading) {
      return (
        <>
          <div className="sheet-scroll reading">
            {reading.warnings.length > 0 && <div className="notice" data-tone="template"><TriangleAlert aria-hidden /><ul>{reading.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
            <section><h3>{reading.title}</h3>{reading.details && <p>{reading.details}</p>}<Facts facts={reading.facts} /></section>
            {reading.subjects.length > 0 && <h4>{t('import.also')}</h4>}
            {reading.subjects.map((s, i) => (
              <section key={i} data-off={!kept.has(i) || undefined}>
                <label className="check"><input type="checkbox" checked={kept.has(i)} onChange={() => toggle(i)} /><span>{s.name}<small>{t(`import.kind.${s.kind}`)}</small></span></label>
                {s.details && <p>{s.details}</p>}
                <Facts facts={s.facts} />
              </section>
            ))}
          </div>
          <p className="muted">{t('import.checkHint')}</p>
          <button className="button" data-primary disabled={!!busy} onClick={() => void stack({ ...reading, subjects: reading.subjects.filter((_, i) => kept.has(i)) })}><FolderCheck />{t(busy ? 'import.storing' : 'import.stack')}</button>
        </>
      )
    }
    return (
      <>
        <label className="button file-button" data-tone={picked ? undefined : 'template'}>
          <FileText aria-hidden /><span className="clip">{picked?.file.name ?? t('import.choose')}</span>
          <input type="file" accept={ACCEPTED} disabled={!!busy} onChange={(e) => {
            void choose(e.target.files?.[0])
            e.target.value = ''
          }} />
        </label>
        {!picked && <p className="muted">{t('import.types')}</p>}
        {problem && <p className="notice" data-tone="error">{t(`import.problem.${problem}`)}</p>}
        {picked?.known ? (
          <>
            <p className="notice">{t('import.known')}</p>
            <button className="button" data-tone="view" onClick={() => select(picked.entity)}>{t('import.openKnown')}</button>
          </>
        ) : picked && (
          <>
            {busy === 'reading' ? <p className="notice" role="status">{t('import.reading', seconds)}</p>
              : <button className="button" data-primary disabled={!relay.claude || !!busy} onClick={() => void read()}><ScanText />{t('import.read')}</button>}
            <p className="muted">{t(relay.claude ? 'import.privacy' : 'import.noClaude')}</p>
            {busy === 'reading' ? <button className="button" onClick={() => work.current?.abort()}>{t('import.cancel')}</button>
              : <button className="button" disabled={!!busy} onClick={() => void stack(emptyReading(picked.file))}><PencilLine />{t(busy ? 'import.storing' : 'import.byHand')}</button>}
          </>
        )}
      </>
    )
  }
  return (
    <Sheet title={t('action.importDocument')} className="import">
      {body()}
      {error && <p className="notice" data-tone="error" role="alert">{t('import.failed', error)}</p>}
    </Sheet>
  )
}
