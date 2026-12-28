import React, { useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useUIStore, usePick } from '../../store'
import { useLibrary } from '../../store/library'
import { useIsMobile } from '../../hooks/useIsMobile'
import { touch } from '../../ui/motion'
import { Icon } from '../../ui/Icon'

type Message = ReturnType<typeof useUIStore.getState>['toasts'][number]

/** All that may be at the bottom of a phone's screen: bars, sheets, and buttons that stay in view. */
const LOW = '.nav, .vb, .selbar, .formbar, .sheet, .cta, .prend, .foot'
/** How far from the bottom of the screen a message has to be to lie on none of them. */
function floor(): number {
  const view = window.visualViewport, height = window.innerHeight
  const start = view ? Math.min(height, view.offsetTop + view.height) : height
  const boxes = [...document.querySelectorAll(LOW)].map(e => e.getBoundingClientRect()).filter(r => r.height && r.width)
  let at = start
  // On one there may be another. What fills the screen has no place above it
  for (let r; (r = boxes.find(b => b.top < at - 1 && b.bottom > at - 60 && b.top > height * .4));) at = r.top
  return height - at
}
function useFloor(on: boolean): React.CSSProperties | undefined {
  const [at, setAt] = useState(0), [slides, setSlides] = useState(false)
  useLayoutEffect(() => {
    if (!on) return
    setAt(floor())
    // They come and go while the message is there, and it goes along
    const again = setInterval(() => { setSlides(true); setAt(floor()) }, 150)
    return () => { clearInterval(again); setSlides(false) }
  }, [on])
  return on ? { bottom: at + 8, transition: slides ? undefined : 'none' } : undefined
}

const Toast: React.FC<{ t: Message; onGone: () => void }> = ({ t, onGone }) => {
  /** The side it was pushed to: 1 is right */
  const [away, setAway] = useState(0)
  const moved = useRef(false)
  return (
    <m.div
      layout className="toast" onClick={onGone}
      initial={{ opacity: 0, y: 30, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={away ? { opacity: 0, x: away * window.innerWidth * .8, transition: { duration: 0.2 } } : { opacity: 0, y: 15, transition: { duration: 0.17 } }} transition={touch}
      drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={1} dragMomentum={false}
      onPointerDownCapture={() => { moved.current = false }} onDragStart={() => { moved.current = true }}
      onDragEnd={(_, { offset, velocity }) => { if (Math.abs(offset.x) > 70 || Math.abs(velocity.x) > 500 && offset.x * velocity.x > 0) { setAway(Math.sign(offset.x)); onGone() } }}
      // A mouse that let go after pushing says "click" as well, and it may be on the button
      onClickCapture={e => { if (moved.current) { e.stopPropagation(); e.preventDefault() } }}
    >
      {t.type !== 'info' && <Icon name={t.type === 'success' ? 'check' : 'warn'} size={20} />}
      <span>{t.message}</span>
      {t.undo && <>
        <button onClick={t.undo}>{t.undoLabel ?? 'ביטול'}</button>
        <i key={t.again} className="left-to-undo" aria-hidden="true" onAnimationEnd={onGone} />
      </>}
    </m.div>
  )
}

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = usePick(useUIStore, 'toasts', 'removeToast')
  // The result sheet already says that it worked
  const quiet = useLibrary(s => !!s.result)
  const phone = useIsMobile(), shown = toasts.filter(t => !(quiet && t.type === 'success'))
  const place = useFloor(phone && shown.length > 0)
  return (
    <div className="toast-container no-print" role="status" style={place}>
      <AnimatePresence>
        {shown.map(t => <Toast key={t.id} t={t} onGone={() => removeToast(t.id)} />)}
      </AnimatePresence>
    </div>
  )
}
