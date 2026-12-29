import '@fontsource-variable/instrument-sans'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { startReminders } from './state/reminders'
import { start } from './state/store'
import { App } from './ui/App'
import './ui/styles.css'
import './ui/palettes.css'

startReminders()
start()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
