import '@fontsource-variable/inter'
import '@fontsource/anton/400.css'
import '@fontsource/caveat/500.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App } from './App'

registerSW({ immediate: true })

// Bittet den Browser, die lokalen Daten nicht bei Speicherknappheit zu verwerfen.
void navigator.storage?.persist?.()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
