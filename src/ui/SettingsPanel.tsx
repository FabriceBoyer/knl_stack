import { Bell, CalendarArrowDown, Check, Download, RotateCw, ScanText, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { normalizeServerUrl } from '../core/sparql'
import { checkFiles, relayStatus } from '../state/importer'
import { DEFAULTS, PALETTES } from '../state/settings'
import { askNotifications, exportCalendar, notificationPermission, testNotification } from '../state/reminders'
import { clearHistory, exportGraph, messageOf, notify, reconnect, refreshInterface, updateSettings, useStore, wikidata } from '../state/store'
import { useLang, useT } from './hooks'
import { Segments } from './SearchPanel'

const isMixedContent = (server: string) => {
  const url = normalizeServerUrl(server)
  return location.protocol === 'https:' && /^http:\/\/(?!localhost|127\.|\[::1\])/i.test(url)
}

/** Says whether documents can be stored and read, by really asking. */
function RelaySection() {
  const t = useT()
  const [report, setReport] = useState<{ ok: boolean; lines: string[] } | 'checking'>()
  const check = async () => {
    setReport('checking')
    const status = await relayStatus()
    if (!status) return setReport({ ok: false, lines: [t('import.noRelay')] })
    const files = status.files ? await checkFiles().then(() => '', messageOf) : undefined
    setReport({
      ok: status.claude && files === '',
      lines: [files === undefined ? t('import.noFiles') : files ? t('import.failed', files) : t('import.filesOk'), t(status.claude ? 'import.claudeOk' : 'import.noClaude')],
    })
  }
  return (
    <section>
      <h3>{t('import.title')}</h3>
      {report && report !== 'checking' && <div className="notice" role="status" data-tone={report.ok ? 'ok' : 'error'}>{report.lines.map((l) => <p key={l}>{l}</p>)}</div>}
      <button className="button" disabled={report === 'checking'} onClick={() => void check()}><ScanText />{t('import.check')}</button>
      <small>{t('import.checkRelayHint')}</small>
    </section>
  )
}

export function SettingsPanel() {
  const t = useT()
  const lang = useLang()
  const { settings, status, statusError, summaries } = useStore()
  const [server, setServer] = useState(settings.server)
  const [permission, setPermission] = useState(notificationPermission)
  const [relay, setRelay] = useState(settings.relay)
  const [api, setApi] = useState(settings.api)
  const [sparql, setSparql] = useState(settings.sparql)
  const [count, setCount] = useState(0)
  useEffect(() => void wikidata.cache.count().then(setCount), [summaries])

  const save = (e: FormEvent) => {
    e.preventDefault()
    const patch = { relay: relay.trim(), server: server.trim() || DEFAULTS.server, api: api.trim() || DEFAULTS.api, sparql: sparql.trim() || DEFAULTS.sparql }
    setServer(patch.server)
    setApi(patch.api)
    setSparql(patch.sparql)
    const same = patch.server === settings.server
    updateSettings(patch)
    if (same) void reconnect()
  }
  return (
    <div className="panel-scroll settings">
      <form onSubmit={save}>
        <label>{t('settings.server')}
          <input value={server} onChange={(e) => setServer(e.target.value)} inputMode="url" autoCapitalize="none" spellCheck={false} placeholder={DEFAULTS.server} />
          <small>{t('settings.serverHint')}</small>
        </label>
        <p className="notice" role="status" data-tone={status === 'online' ? 'ok' : status === 'offline' ? 'error' : undefined}>
          {status === 'offline' ? t('settings.offline', statusError) : t(`settings.${status}`)}
        </p>
        {isMixedContent(server) && <p className="notice" data-tone="error">{t('settings.mixed')}</p>}
        <label>{t('settings.relay')}
          <input value={relay} onChange={(e) => setRelay(e.target.value)} inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="https://…ts.net" />
          <small>{t('settings.relayHint')}</small>
        </label>
        <label>{t('settings.api')}
          <input value={api} onChange={(e) => setApi(e.target.value)} inputMode="url" autoCapitalize="none" spellCheck={false} />
        </label>
        <label>{t('settings.sparql')}
          <input value={sparql} onChange={(e) => setSparql(e.target.value)} inputMode="url" autoCapitalize="none" spellCheck={false} />
          <small>{t('settings.sparqlHint')}</small>
        </label>
        <button className="button" data-primary>{t('settings.save')}</button>
      </form>
      <section>
        <h3>{t('settings.lang')}</h3>
        <div className="segments" role="group" aria-label={t('settings.lang')}>
          {([['auto', t('settings.auto')], ['fr', 'Français'], ['en', 'English']] as const).map(([v, label]) => (
            <button key={v} aria-pressed={settings.lang === v} onClick={() => updateSettings({ lang: v })}>{label}</button>
          ))}
        </div>
        <h3>{t('settings.theme')}</h3>
        <Segments value={settings.theme} onChange={(theme) => updateSettings({ theme })} label={t('settings.theme')}
          options={[['auto', 'settings.auto'], ['light', 'settings.light'], ['dark', 'settings.dark']]} />
        <h3>{t('settings.palette')}</h3>
        <div className="swatches" role="radiogroup" aria-label={t('settings.palette')}>
          {PALETTES.map((p) => (
            <button key={p} className="swatch" role="radio" data-palette={p} aria-checked={settings.palette === p} onClick={() => updateSettings({ palette: p })}>
              <span aria-hidden>{['--view', '--stack', '--stackable', '--link'].map((c) => <i key={c} style={{ background: `var(${c})` }} />)}</span>
              <span>{t(`palette.${p}`)}{settings.palette === p && <Check aria-hidden />}</span>
            </button>
          ))}
        </div>
      </section>
      <RelaySection />
      <section>
        <h3>{t('reminders.title')}</h3>
        <p className="notice" data-tone={permission === 'granted' ? 'ok' : undefined}>{t(`reminders.${permission}`)}</p>
        {permission === 'default' && <button className="button" data-tone="view" onClick={() => void askNotifications().then(setPermission)}><Bell />{t('reminders.allow')}</button>}
        {permission === 'granted' && <button className="button" onClick={() => void testNotification()}><Bell />{t('reminders.test')}</button>}
        <button className="button" disabled={status !== 'online'} onClick={() => void exportCalendar()}><CalendarArrowDown />{t('action.exportCalendar')}</button>
        <small>{t('reminders.hint')}</small>
      </section>
      <section>
        <h3>{t('settings.interface')}</h3>
        <p className="muted">{t('settings.version', new Date(__BUILD_DATE__).toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { dateStyle: 'long', timeStyle: 'short' }))}</p>
        <button className="button" onClick={() => void refreshInterface()}><RotateCw />{t('action.refreshInterface')}</button>
        <small>{t('settings.refreshHint')}</small>
      </section>
      <section>
        <h3>{t('settings.cache')}</h3>
        <p className="muted">{t('settings.cacheCount', count)}</p>
        <button className="button" onClick={() => void wikidata.cache.clear().then(() => { setCount(0); notify(t('settings.cleared')) })}><Trash2 />{t('settings.clearCache')}</button>
      </section>
      <section>
        <h3>{t('settings.data')}</h3>
        <button className="button" disabled={status !== 'online'} onClick={() => void exportGraph()}><Download />{t('action.export')}</button>
        <button className="button" disabled={status !== 'online'} onClick={() => void clearHistory('lastVisited')}><Trash2 />{t('settings.clearNav')}</button>
        <button className="button" disabled={status !== 'online'} onClick={() => void clearHistory('lastStacked')}><Trash2 />{t('settings.clearStacked')}</button>
        <button className="button" disabled={status !== 'online'} onClick={() => void clearHistory('applied')}><Trash2 />{t('settings.clearApplied')}</button>
      </section>
    </div>
  )
}
