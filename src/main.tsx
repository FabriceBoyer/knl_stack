import '@fontsource-variable/instrument-sans'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { start } from './state/store'
import { App } from './ui/App'
import './ui/styles.css'
import './ui/palettes.css'

start()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
