import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { LazyMotion, MotionConfig, domMax } from 'motion/react'
import { Screens } from './shell/Screens'
import { ErrorBoundary } from './components/ui/ErrorBoundary'
import { glide } from './ui/motion'
import './index.css'

// pdf.js v5 uses Map.prototype.getOrInsertComputed — a brand-new JS feature
// missing from Safari and slightly-older Chrome, where page rendering would
// crash outright. Tiny polyfills keep the viewer working everywhere.
for (const proto of [Map.prototype, WeakMap.prototype] as any[]) {
  if (!proto.getOrInsertComputed) {
    proto.getOrInsertComputed = function (key: unknown, cb: (k: unknown) => unknown) {
      if (!this.has(key)) this.set(key, cb(key))
      return this.get(key)
    }
  }
  if (!proto.getOrInsert) {
    proto.getOrInsert = function (key: unknown, value: unknown) {
      if (!this.has(key)) this.set(key, value)
      return this.get(key)
    }
  }
}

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

createRoot(document.getElementById('root')!).render(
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
