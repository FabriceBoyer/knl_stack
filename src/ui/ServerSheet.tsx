import { Check, Copy, ExternalLink, Plug } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { closeSheet, connectTo, useStore } from '../state/store'
import { useT } from './hooks'
import { Segments } from './SearchPanel'
import { Sheet } from './Sheet'

/** Default address of the commands below, reachable from the same computer only. */
const LOCAL = 'http://localhost:7878'
const DOCKER = 'docker run -d --name oxigraph --restart unless-stopped -p 127.0.0.1:7878:7878 -v oxigraph-data:/data ghcr.io/oxigraph/oxigraph serve --location /data --bind 0.0.0.0:7878 --cors'
const INSTALL = 'https://github.com/oxigraph/oxigraph/tree/main/cli#installation'

function Command({ children }: { children: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const code = useRef<HTMLElement>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(children)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Not allowed here: selected, it can still be copied by hand.
      getSelection()?.selectAllChildren(code.current!)
    }
  }
  return (
    <div className="command">
      <code ref={code}>{children}</code>
      <button type="button" className="icon-button" aria-label={t(copied ? 'server.copied' : 'server.copy')} onClick={() => void copy()}>{copied ? <Check /> : <Copy />}</button>
    </div>
  )
}

/** Why a graph server is needed, how to install one, and where to give its address. */
export function ServerSheet() {
  const t = useT()
  const { status, statusError, settings } = useStore()
  const [address, setAddress] = useState(settings.server)
  const [way, setWay] = useState<'docker' | 'python'>('docker')
  const result = useRef<HTMLParagraphElement>(null)
  const [tried, setTried] = useState(false)
  useEffect(() => {
    if (tried && status !== 'connecting') result.current?.scrollIntoView({ block: 'nearest' })
  }, [tried, status])
  const connect = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    void connectTo(address)
  }
  return (
    <Sheet title={t('server.title')} className="server-help">
      <div className="sheet-scroll">
        {status === 'offline' && <p className="notice" data-tone="error">{t('server.unreachable', settings.server, statusError)}</p>}
        <p>{t('server.why')}</p>
        <h3>{t('server.have')}</h3>
        <p>{t('server.haveHelp')}</p>
        <h3>{t('server.install')}</h3>
        <p>{t('server.installHelp')}</p>
        <Segments value={way} onChange={setWay} label={t('server.install')} options={[['docker', 'server.docker'], ['python', 'server.python']]} />
        {way === 'docker' ? <Command>{DOCKER}</Command> : <><Command>pip install oxigraph</Command><Command>oxigraph serve --location oxigraph-data --cors</Command></>}
        <p className="muted">{t(way === 'docker' ? 'server.dockerHelp' : 'server.pythonHelp')}</p>
        <a className="button" href={INSTALL} target="_blank" rel="noreferrer"><ExternalLink />{t('server.other')}</a>
        <h3>{t('server.phone')}</h3>
        <p>{t('server.phoneHelp')}</p>
        <Command>tailscale serve --bg 7878</Command>
        <p className="notice" data-tone="template">{t('server.safety')}</p>
      </div>
      <form className="node-form" onSubmit={connect}>
        <label>{t('settings.server')}
          <input value={address} onChange={(e) => setAddress(e.target.value)} required inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} />
        </label>
        {tried && status !== 'connecting' && (
          <p ref={result} className="notice" role="status" data-tone={status === 'online' ? 'ok' : 'error'}>{status === 'online' ? t('settings.online') : t('settings.offline', statusError)}</p>
        )}
        <div className="server-actions">
          {address !== LOCAL && <button type="button" className="button" onClick={() => setAddress(LOCAL)}>localhost:7878</button>}
          {tried && status === 'online' && address === settings.server
            ? <button key="close" type="button" className="button" data-primary onClick={closeSheet}><Check />{t('close')}</button>
            : <button key="connect" className="button" data-primary disabled={status === 'connecting'}><Plug />{t(status === 'connecting' ? 'settings.connecting' : 'server.connect')}</button>}
        </div>
      </form>
    </Sheet>
  )
}
