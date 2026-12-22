import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { onSystemBack } from '../native/back'

type Anchor = Element | { x: number; y: number }

/** A small window by the thing that opened it. Gone at a press anywhere else. */
export const Popover: React.FC<{ anchor: Anchor; onClose: () => void; label: string; className?: string; children: React.ReactNode }> = ({ anchor, onClose, label, className = '', children }) => {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<React.CSSProperties>({ visibility: 'hidden' })
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const el = ref.current!
    const place = () => {
      const a = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y }
      const w = el.offsetWidth, h = el.offsetHeight, W = window.innerWidth, H = window.innerHeight, gap = anchor instanceof Element ? 8 : 2
      const under = a.bottom + gap + h <= H - 8
      // Starts at the side the writing starts at
      const left = Math.max(8, Math.min(W - w - 8, a.right - w))
      setAt({ left, top: under ? a.bottom + gap : Math.max(8, a.top - gap - h) })
    }
    place()
    const watch = new ResizeObserver(place)
    watch.observe(el)
    return () => watch.disconnect()
  }, [anchor])

  useEffect(() => {
    const outside = (e: Event) => { const t = e.target as Node; if (!ref.current?.contains(t) && !(anchor instanceof Element && anchor.contains(t))) close.current() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current() } }
    const gone = () => close.current()
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('wheel', outside, { capture: true, passive: true })
    window.addEventListener('resize', gone)
    const back = onSystemBack(gone)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('wheel', outside, true)
      window.removeEventListener('resize', gone)
      back?.()
    }
  }, [anchor])

  return createPortal(<div ref={ref} data-ui className={`pop ${className}`} role="dialog" aria-label={label} style={at}>{children}</div>, document.body)
}
