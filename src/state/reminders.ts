import { APPOINTMENT, APPOINTMENT_LINKS, dueReminders, readAppointments, type Appointment } from '../core/calendar'
import { isUpcoming, toCalendarFile } from '../core/ics'
import { isEntityId, labelOf, pickText, type EntityId } from '../core/model'
import { translator } from '../i18n'
import { download, lang, messageOf, notify, repository, select, useStore } from './store'

/** Until when reminders were already shown on this device. */
const SEEN = 'knl-reminders'
const DAY = 24 * 60 * 60_000
const REREAD = 5 * 60_000

const read = async () => readAppointments(await repository().dated(APPOINTMENT, APPOINTMENT_LINKS))
const when = (d: Date, allDay: boolean) =>
  d.toLocaleString(lang() === 'fr' ? 'fr-FR' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(allDay ? {} : { hour: '2-digit', minute: '2-digit' }) })

/* ---------- System notifications ---------- */
export type Permission = NotificationPermission | 'unsupported'
export const notificationPermission = (): Permission =>
  'Notification' in window && 'serviceWorker' in navigator && isSecureContext ? Notification.permission : 'unsupported'
export async function askNotifications(): Promise<Permission> {
  if (notificationPermission() === 'default') await Notification.requestPermission()
  return notificationPermission()
}
/** Android only accepts notifications that come from the service worker. */
async function showNotification(title: string, body: string, tag: string, node?: EntityId) {
  if (notificationPermission() !== 'granted') return
  const worker = await navigator.serviceWorker.ready
  await worker.showNotification(title, { body, tag, data: { node } })
}
export async function testNotification() {
  const t = translator(lang())
  try {
    await showNotification(t('reminders.testTitle'), t('reminders.testBody'), 'test')
  } catch (e) {
    notify(t('reminders.failed', messageOf(e)))
  }
}

/* ---------- Watching the clock ---------- */
let list: Appointment[] = []
let readKey = ''
let readAt = 0
let running = false

async function check() {
  const { status, revision, settings: { server } } = useStore.getState()
  if (running || status !== 'online') return
  running = true
  try {
    const key = `${server} ${revision}`
    // Read again from time to time: another device may have added some.
    if (key !== readKey || Date.now() - readAt > REREAD) {
      list = await read()
      readKey = key
      readAt = Date.now()
    }
    const now = Date.now()
    const seen = Number(localStorage.getItem(SEEN))
    localStorage.setItem(SEEN, String(now))
    // The first time, nothing is late. After a long absence, only the last day matters.
    const due = seen ? dueReminders(list, new Date(Math.max(seen, now - DAY)), new Date(now)) : []
    if (!due.length) return
    const names = new Map((await repository().summaries(due.map((r) => r.node)).catch(() => [])).map((s) => [s.id, s]))
    const alerts = due.map((r) => ({
      key: `${r.node} ${r.start.getTime()}`, node: r.node, label: labelOf(names.get(r.node), r.node, lang()), text: when(r.start, r.allDay),
    }))
    useStore.setState((s) => ({ alerts: [...s.alerts.filter((a) => !alerts.some((b) => b.key === a.key)), ...alerts] }))
    await Promise.all(alerts.map((a) => showNotification(a.label, a.text, a.key, a.node)))
  } catch {
    // The connection banner tells about the server; the next check catches up.
  } finally {
    running = false
  }
}

export function startReminders() {
  if ('serviceWorker' in navigator && isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined)
    navigator.serviceWorker.addEventListener('message', (e) => {
      const node = e.data?.select
      if (typeof node !== 'string' || !isEntityId(node)) return
      dismissAlerts(node)
      select(node)
    })
  }
  setInterval(() => void check(), 15_000)
  document.addEventListener('visibilitychange', () => void check())
  useStore.subscribe((s, old) => {
    if (s.status !== old.status || s.revision !== old.revision) void check()
  })
}
export const dismissAlerts = (node: EntityId) => useStore.setState((s) => ({ alerts: s.alerts.filter((a) => a.node !== node) }))

/* ---------- To the phone's own calendar ---------- */
/** One appointment, or all those to come, with their reminders as alarms. */
export async function exportCalendar(node?: EntityId) {
  const t = translator(lang())
  try {
    const wanted = (await read()).filter((a) => (node ? a.node === node : isUpcoming(a)))
    if (!wanted.length) return notify(t(node ? 'reminders.noDate' : 'reminders.nothing'))
    const texts = new Map((await repository().summaries(wanted.flatMap((a) => [a.node, ...a.places]))).map((s) => [s.id, s]))
    const name = (id: EntityId) => labelOf(texts.get(id), id, lang())
    const file = toCalendarFile(wanted, (a) => ({
      label: name(a.node), description: pickText(texts.get(a.node)?.descriptions, lang()), place: a.places.map(name).join(', '),
    }))
    download(new Blob([file], { type: 'text/calendar' }), `knl-${node ?? 'calendar'}.ics`)
  } catch (e) {
    notify(t('reminders.failed', messageOf(e)))
  }
}
