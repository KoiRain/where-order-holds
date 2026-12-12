import './ui/optics/index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { reloadLevels } from './save/levels'
import { initializeFiles } from './save/fileStorage'
import { loadAuthoredParts } from './save/authoredParts'
import App from './App'
import { FadeProvider } from './ui/FadeLayer'
import { loadTunables } from './ui/game/tunablesStore'

const launcherToken = new URLSearchParams(location.search).get('launcher')
if (launcherToken && location.protocol === 'http:' && location.hostname === '127.0.0.1') {
  const connection = new EventSource(`./api/cunxu-window?launcher=${encodeURIComponent(launcherToken)}`)
  // Keep the page subscribed for its lifetime, including through backgrounding.
  addEventListener('pagehide', () => connection.close(), { once: true })
  addEventListener('pageshow', event => { if (event.persisted) location.reload() })
}

try {
  await initializeFiles()
  reloadLevels()
  loadAuthoredParts()
  loadTunables()
} catch (error) {
  document.getElementById('root')!.textContent = String(error)
  throw error
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FadeProvider>
      <App />
    </FadeProvider>
  </StrictMode>,
)
