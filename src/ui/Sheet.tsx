import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, useDragControls, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { useIsMobile } from '../hooks/useIsMobile'
import { onSystemBack } from '../native/back'
import { glide, touch } from './motion'
import { usePull } from './usePull'

interface Props {
  open: boolean
  onClose: () => void
  label: string
  role?: 'dialog' | 'alertdialog'
  children: React.ReactNode
}

/** Comes up from the bottom on a phone and can be pulled down; a window in the middle on a PC. */
export const Sheet: React.FC<Props> = ({ open, ...rest }) =>
  createPortal(<AnimatePresence>{open && <Body key="sheet" {...rest} />}</AnimatePresence>, document.body)

const Body: React.FC<Omit<Props, 'open'>> = ({ onClose, label, role = 'dialog', children }) => {
  const phone = useIsMobile()
  // On its way out it takes nothing more: what is under it is free at once
  const here = useIsPresent()
  const drag = useDragControls()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    if (!ref.current?.contains(before)) ref.current?.focus({ preventScroll: true })
    const sheet = ref.current
    // Unless what was chosen here has taken the focus somewhere already
    return () => { const now = document.activeElement; if (!now || now === document.body || sheet?.contains(now)) before?.focus?.({ preventScroll: true }) }
  }, [])

  useEffect(() => { if (here) return onSystemBack(onClose) }, [here, onClose])
  usePull(ref, phone, onClose)

  // Escape closes the topmost sheet only, and Tab stays inside it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[data-over-sheets]')) return
      const all = document.querySelectorAll('.no-print:not([inert]) > .sheet-box > .sheet')
      if (all[all.length - 1] !== ref.current) return
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      if (e.key === 'Tab') {
        const stops = [...ref.current!.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]')]
          .filter(x => !x.hasAttribute('disabled') && x.offsetParent)
        const at = stops.indexOf(document.activeElement as HTMLElement)
        if (!stops.length) e.preventDefault()
        else if (e.shiftKey ? at <= 0 : at === stops.length - 1) { e.preventDefault(); stops[e.shiftKey ? stops.length - 1 : 0].focus() }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div className="no-print" inert={!here}>
      <m.div className="scrim" onClick={onClose}
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.18 } }} transition={{ duration: 0.22 }} />
      <div className="sheet-box">
        <m.div
          ref={ref} className="sheet" role={role} aria-modal="true" aria-label={label} tabIndex={-1}
          initial={phone ? { y: '100%' } : { scale: 0.92, opacity: 0 }}
          animate={phone ? { y: 0 } : { scale: 1, opacity: 1 }}
          exit={phone ? { y: '100%', transition: { duration: 0.26, ease: [0.4, 0, 0.6, 1] } } : { scale: 0.96, opacity: 0, transition: { duration: 0.15 } }}
          transition={phone ? glide : touch}
          drag={phone ? 'y' : false} dragControls={drag} dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 1 }}
          onDragEnd={(_, info) => { if (info.offset.y > 90 || info.velocity.y > 600) onClose() }}
        >
          <m.div className="grab" onPointerDown={e => { if (e.pointerType === 'mouse') drag.start(e) }} onClick={onClose} />
          {children}
        </m.div>
      </div>
    </div>
  )
}
