import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { parseShareRoute } from './lib/shareRoute'

const shareRoute = parseShareRoute(window.location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App shareId={shareRoute?.id ?? null} />
  </StrictMode>,
)
