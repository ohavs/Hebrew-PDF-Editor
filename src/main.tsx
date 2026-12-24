import './render/polyfill'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { LazyMotion, MotionConfig, domMax } from 'motion/react'
import { Screens } from './shell/Screens'
import { ErrorBoundary } from './components/ui/ErrorBoundary'
import { glide } from './ui/motion'
import './index.css'

// A new deploy while the app is open purges the old service-worker cache;
// lazy chunks from the previous version then 404 mid-session. Recover by
// reloading once onto the fresh version instead of surfacing an error.
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault()
  if (!sessionStorage.getItem('chunkReloaded')) {
    sessionStorage.setItem('chunkReloaded', '1')
    window.location.reload()
  }
})
window.addEventListener('load', () => {
  // Successful load → arm the guard again for future deploys
  setTimeout(() => sessionStorage.removeItem('chunkReloaded'), 10000)
})

// Apply the saved theme before first paint — on every route, with no flash
if (localStorage.getItem('darkMode') === 'true') {
  document.documentElement.classList.add('dark')
}

const show = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <HashRouter>
        <LazyMotion features={domMax} strict>
          <MotionConfig reducedMotion="user" transition={glide}><Screens /></MotionConfig>
        </LazyMotion>
      </HashRouter>
    </ErrorBoundary>
  </StrictMode>,
)

// Spelled out rather than imported, so the website's build drops the module
if (import.meta.env.MODE === 'native') import('./native/start').then(m => m.start().catch(console.error).then(show).then(m.shown), e => { console.error(e); show() })
else show()
