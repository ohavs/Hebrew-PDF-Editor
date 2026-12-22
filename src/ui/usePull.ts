import { useEffect, useRef } from 'react'

// These have a use of their own for a finger that moves
const BUSY = 'canvas, input[type=range], select, [data-no-pull]'
const CLOSE_AT = 90, FLICK = 0.55

/**
 * A sheet comes down from wherever the finger is, not only from its handle:
 * content that is scrolled to its top hands the movement over to the sheet.
 */
export function usePull(ref: React.RefObject<HTMLElement | null>, on: boolean, onClose: () => void) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const sheet = ref.current, box = sheet?.parentElement
    if (!on || !sheet || !box) return
    let mode: 'idle' | 'wait' | 'scroll' | 'pull' = 'idle'
    let x = 0, y = 0, last = 0, at = 0, speed = 0, scrollers: HTMLElement[] = []

    const start = (e: TouchEvent) => {
      const t = e.target as HTMLElement
      if (mode === 'pull') { settle(); mode = 'idle'; return }
      if (e.touches.length > 1 || (t.closest(BUSY) && sheet.contains(t.closest(BUSY)))) { mode = 'idle'; return }
      scrollers = []
      for (let n: HTMLElement | null = t; n; n = n.parentElement) {
        const css = getComputedStyle(n)
        // Handles for sorting pages
        if (css.touchAction === 'none' && !n.classList.contains('grab')) { mode = 'idle'; return }
        if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(css.overflowY)) scrollers.push(n)
        if (n === sheet) break
      }
      mode = 'wait'
      x = e.touches[0].clientX; y = last = e.touches[0].clientY; at = e.timeStamp; speed = 0
    }
    const move = (e: TouchEvent) => {
      if (mode === 'idle') return
      const now = e.touches[0].clientY, down = now - y
      if (mode === 'wait') {
        const side = Math.abs(e.touches[0].clientX - x)
        if (Math.abs(down) < 4 && side < 4) return
        if (side > Math.abs(down)) { mode = 'idle'; return }
        mode = down > 0 && scrollers.every(n => n.scrollTop <= 0) ? 'pull' : 'scroll'
      } else if (mode === 'scroll' && now > last && scrollers.every(n => n.scrollTop <= 0)) {
        // Scrolled back to the top and still going down
        mode = 'pull'; y = now
      }
      const passed = e.timeStamp - at
      if (passed > 0) speed = 0.6 * (now - last) / passed + 0.4 * speed
      last = now; at = e.timeStamp
      if (mode !== 'pull') return
      if (e.cancelable) e.preventDefault()
      box.style.transition = 'none'
      box.style.transform = `translateY(${Math.max(0, now - y)}px)`
    }
    const settle = () => { box.style.transition = 'transform .4s var(--soft-sp)'; box.style.transform = '' }
    const end = (e: TouchEvent) => {
      if (mode !== 'pull') { mode = 'idle'; return }
      mode = 'idle'
      const went = last - y
      if (e.type === 'touchend' && went > 12 && (went > CLOSE_AT || (speed > FLICK && e.timeStamp - at < 80))) close.current()
      else settle()
    }
    sheet.addEventListener('touchstart', start, { passive: true })
    sheet.addEventListener('touchmove', move, { passive: false })
    sheet.addEventListener('touchend', end)
    sheet.addEventListener('touchcancel', end)
    return () => {
      sheet.removeEventListener('touchstart', start)
      sheet.removeEventListener('touchmove', move)
      sheet.removeEventListener('touchend', end)
      sheet.removeEventListener('touchcancel', end)
    }
  }, [ref, on])
}
