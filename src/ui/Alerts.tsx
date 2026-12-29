import { Bell, X } from 'lucide-react'
import { dismissAlerts } from '../state/reminders'
import { select, useStore } from '../state/store'
import { useT } from './hooks'

/** Reminders stay until they are opened or closed: a passing message could be missed. */
export function Alerts() {
  const t = useT()
  const alerts = useStore((s) => s.alerts)
  if (!alerts.length) return null
  return (
    <ul className="alerts" role="alert" aria-label={t('reminders.title')}>
      {alerts.map((a) => (
        <li key={a.key}>
          <button className="alert-main" onClick={() => {
            dismissAlerts(a.node)
            select(a.node)
          }}><Bell aria-hidden /><span><strong>{a.label}</strong><small>{a.text}</small></span></button>
          <button className="icon-button" aria-label={t('reminders.dismiss', a.label)} onClick={() => useStore.setState({ alerts: alerts.filter((x) => x !== a) })}><X /></button>
        </li>
      ))}
    </ul>
  )
}
