import { Bell, CalendarArrowDown, Check, Download, RotateCw, ScanText, Server, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent, type InputHTMLAttributes } from 'react'
import { normalizeServerUrl } from '../core/sparql'
import { checkFiles, importAccess } from '../state/importer'
import { DEFAULTS, PALETTES } from '../state/settings'
import { askNotifications, exportCalendar, notificationPermission, testNotification } from '../state/reminders'
import { clearHistory, exportGraph, messageOf, notify, reconnect, refreshInterface, updateSettings, useStore, wikidata } from '../state/store'
import { useLang, useT } from './hooks'
import { Segments } from './SearchPanel'

const isMixedContent = (server: string) => {
  const url = normalizeServerUrl(server)
  return location.protocol === 'https:' && /^http:\/\/(?!localhost|127\.|\[::1\])/i.test(url)
}

/** Access to Claude and ownCloud, typed here or left to the relay, and a check that really asks. */
function ImportSection() {
  const t = useT()
  const settings = useStore((s) => s.settings)
  const [form, setForm] = useState(() => ({
    claudeKey: settings.claudeKey, cloudUrl: settings.cloudUrl, cloudUser: settings.cloudUser,
    cloudPassword: settings.cloudPassword, cloudFolder: settings.cloudFolder, relay: settings.relay,
  }))
  const [report, setReport] = useState<{ ok: boolean; lines: string[] } | 'checking'>()
  const keep = (values: typeof form) => {
    setForm(values)
    updateSettings(values)
  }
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const v = Object.fromEntries(Object.entries(form).map(([k, x]) => [k, x.trim()])) as typeof form
    keep({ ...v, cloudUrl: v.cloudUrl || DEFAULTS.cloudUrl, cloudFolder: v.cloudFolder || DEFAULTS.cloudFolder })
    setReport('checking')
    const access = await importAccess()
    const files = access.files ? await checkFiles().then(() => '', messageOf) : undefined
    setReport({
      ok: files === '',
      lines: [files === undefined ? t('import.noFiles') : files ? t('import.failed', files) : t('import.filesOk'), t(access.claude ? 'import.claudeOk' : 'import.noClaude')],
    })
  }
  const forget = () => {
    keep({ ...form, claudeKey: '', cloudUser: '', cloudPassword: '' })
    setReport(undefined)
    notify(t('import.forgotten'))
  }
  const input = (name: keyof typeof form, props: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input value={form[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} autoCapitalize="none" autoComplete="off" spellCheck={false} {...props} />
  )
  return (
    <form onSubmit={(e) => void save(e)}>
      <h3>{t('import.title')}</h3>
      <small>{t('import.keysHint')}</small>
      <label>{t('import.claudeKey')}{input('claudeKey', { type: 'password', placeholder: 'sk-ant-…' })}<small>{t('import.claudeKeyHint')}</small></label>
      <label>{t('import.cloudUrl')}{input('cloudUrl', { inputMode: 'url' })}</label>
      <label>{t('import.cloudUser')}{input('cloudUser')}</label>
      <label>{t('import.cloudPassword')}{input('cloudPassword', { type: 'password' })}<small>{t('import.cloudPasswordHint')}</small></label>
      <label>{t('import.cloudFolder')}{input('cloudFolder')}</label>
      <label>{t('settings.relay')}{input('relay', { inputMode: 'url', placeholder: 'https://…ts.net' })}<small>{t('settings.relayHint')}</small></label>
      {report && report !== 'checking' && <div className="notice" role="status" data-tone={report.ok ? 'ok' : 'error'}>{report.lines.map((l) => <p key={l}>{l}</p>)}</div>}
      <button className="button" data-primary disabled={report === 'checking'}><ScanText />{t('import.check')}</button>
      {(settings.claudeKey || settings.cloudPassword) && <button type="button" className="button" onClick={forget}><Trash2 />{t('import.forget')}</button>}
    </form>
  )
}

export function SettingsPanel() {
  const t = useT()
  const lang = useLang()
  const { settings, status, statusError, summaries } = useStore()
  const [server, setServer] = useState(settings.server)
  const [permission, setPermission] = useState(notificationPermission)
  const [api, setApi] = useState(settings.api)
  const [sparql, setSparql] = useState(settings.sparql)
  const [count, setCount] = useState(0)
  useEffect(() => void wikidata.cache.count().then(setCount), [summaries])

  const save = (e: FormEvent) => {
    e.preventDefault()
    const patch = { server: server.trim() || DEFAULTS.server, api: api.trim() || DEFAULTS.api, sparql: sparql.trim() || DEFAULTS.sparql }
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
        {status === 'offline' && <button type="button" className="button" onClick={() => useStore.setState({ sheet: 'server' })}><Server />{t('action.serverHelp')}</button>}
        {isMixedContent(server) && <p className="notice" data-tone="error">{t('settings.mixed')}</p>}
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
      <ImportSection />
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
