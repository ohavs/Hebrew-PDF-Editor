import React, { lazy, Suspense, useEffect, useRef } from 'react'
import { useLocation, type Location } from 'react-router-dom'
import { Finder } from './Finder'
import { AnimatePresence, useIsPresent, type Variants } from 'motion/react'
import * as m from 'motion/react-m'
import { useUIStore } from '../store'
import { useLibrary } from '../store/library'
import { useIsMobile } from '../hooks/useIsMobile'
import { useSessionAutosave } from '../hooks/useSessions'
import App from '../App'
import { ToastContainer } from '../components/ui/Toast'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { PromptDialog } from '../components/ui/PromptDialog'
import { SettingsModal } from '../components/ui/SettingsModal'
import { PrintPage } from '../print/PrintPage'
import { glide } from '../ui/motion'
import { Hero } from './Hero'
import { ResultSheet } from './Result'
import { Shell } from './Shell'

// Spelled out rather than imported, so the website's build drops the module
const NativeShell = import.meta.env.MODE === 'native' ? lazy(() => import('../native/NativeShell')) : null

type Kind = 'shell' | 'editor' | 'print'
const kindOf = (path: string): Kind => path === '/print' ? 'print' : path === '/editor' || path === '/create' ? 'editor' : 'shell'
const DEPTH: Record<Kind, number> = { shell: 0, editor: 1, print: 2 }

interface Move { back: boolean; phone: boolean; hero: boolean }
const still = { transform: 'none' }
// Whole strings, so the browser can run them off the main thread
const screen: Variants = {
  enter: ({ back, phone, hero }: Move) => hero ? { opacity: 0 }
    : back ? { transform: phone ? 'translateX(25%)' : 'scale(0.985)' }
      : phone ? { transform: 'translateX(-100%)' } : { transform: 'translateY(4%)', opacity: 0 },
  here: ({ back, phone, hero }: Move) => hero ? { opacity: 1, transition: { duration: 0.16 } }
    : { transform: back ? (phone ? 'translateX(0%)' : 'scale(1)') : phone ? 'translateX(0%)' : 'translateY(0%)', opacity: 1, transition: glide, transitionEnd: still },
  // Going back, the old screen leaves on top; going in, it waits underneath
  leave: ({ back, phone }: Move) => back
    ? { zIndex: 5, transform: phone ? 'translateX(-100%)' : 'translateY(4%)', opacity: phone ? 1 : 0, transition: glide }
    : { opacity: 0.999, transition: { duration: 0.42 } },
}

/** Lays the screens over one another and moves between them. */
export const Screens: React.FC = () => {
  const location = useLocation()
  const phone = useIsMobile()
  const kind = kindOf(location.pathname)
  const was = useRef({ kind, back: false })
  if (was.current.kind !== kind) was.current = { kind, back: DEPTH[kind] < DEPTH[was.current.kind] }
  const move: Move = { back: was.current.back, phone, hero: kind === 'editor' && !!useLibrary.getState().hero }

  useSessionAutosave()
  useEffect(() => { useLibrary.getState().refresh() }, [])
  const darkMode = useUIStore(s => s.darkMode)
  useEffect(() => { document.documentElement.classList.toggle('dark', darkMode) }, [darkMode])
  useKeyboardHeight()

  return (
    <>
      {NativeShell && <Suspense><NativeShell /></Suspense>}
      <div className="screens">
        <AnimatePresence initial={false} custom={move}>
          <m.div key={kind} className="screen" custom={move} variants={screen} initial="enter" animate="here" exit="leave">
            <Screen kind={kind} location={location} />
          </m.div>
        </AnimatePresence>
      </div>
      <Hero />
      <ResultSheet />
      <Finder />
      <SettingsModal />
      <ConfirmDialog />
      <PromptDialog />
      <ToastContainer />
    </>
  )
}

/** A screen on its way out keeps the address it had, and takes no more input. */
const Screen: React.FC<{ kind: Kind; location: Location }> = ({ kind, location }) => {
  const here = useIsPresent()
  return (
    <div style={{ display: 'contents' }} inert={!here}>
      {kind === 'editor' ? <App create={location.pathname === '/create'} /> : kind === 'print' ? <PrintPage /> : <Shell location={location} />}
    </div>
  )
}

/** iOS never makes room for its keyboard; sheets rise above it with this. */
function useKeyboardHeight() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const onResize = () => document.documentElement.style.setProperty('--kb-height', `${Math.round(Math.max(0, window.innerHeight - vv.height - vv.offsetTop))}px`)
    vv.addEventListener('resize', onResize)
    onResize()
    return () => vv.removeEventListener('resize', onResize)
  }, [])
}
