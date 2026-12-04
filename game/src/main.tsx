import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { reloadLevels } from './save/levels'
import { initializeFiles } from './save/fileStorage'
import { loadAuthoredParts } from './save/authoredParts'
import App from './App'
import { FadeProvider } from './ui/FadeLayer'
import { loadTunables } from './ui/game/tunablesStore'
import './styles.css'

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
