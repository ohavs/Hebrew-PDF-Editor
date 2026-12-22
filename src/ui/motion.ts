import { isAndroid, haptic } from '../native/host'

/** The only two springs in the app: under the finger, and for screens and layout. */
export const touch = { type: 'spring', stiffness: 520, damping: 25 } as const
export const glide = { type: 'spring', stiffness: 230, damping: 30 } as const

const calmQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
export const calm = () => calmQuery.matches

/** The same springs for plain CSS transitions, where the web view knows linear(). */
function easing(k: number, c: number): string {
  const w = Math.sqrt(k), z = c / (2 * w), wd = w * Math.sqrt(1 - z * z), T = Math.min(1.1, 7 / (z * w))
  const points = Array.from({ length: 49 }, (_, i) => {
    const t = T * i / 48
    return i === 0 ? '0' : i === 48 ? '1'
      : (1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t))).toFixed(4)
  })
  return `linear(${points.join()})`
}
if (window.CSS?.supports('transition-timing-function', 'linear(0, 1)')) {
  document.documentElement.style.setProperty('--sp', easing(520, 25))
  document.documentElement.style.setProperty('--soft-sp', easing(230, 30))
}

/** A light tick under the finger. Android's own effect in the app; nothing on a PC. */
export function tap(ms = 8) {
  if (isAndroid) { haptic().catch(() => {}); return }
  if (window.matchMedia('(pointer: coarse)').matches) try { navigator.vibrate?.(ms) } catch { /* not allowed yet */ }
}

// Every button answers the finger, wherever it is
document.addEventListener('click', e => {
  if ((e.target as Element).closest?.('button:not(:disabled), [role=button]')) tap()
}, { capture: true, passive: true })

// The stylesheet speaks of .phone and .desk; this keeps it in step with useIsMobile
const narrow = window.matchMedia('(max-width: 767px)')
const mark = () => {
  document.documentElement.classList.toggle('phone', narrow.matches)
  document.documentElement.classList.toggle('desk', !narrow.matches)
}
mark()
narrow.addEventListener('change', mark)

/** Shake: "not like this". */
export function shake(el: Element | null | undefined) {
  if (!el || calm()) return
  el.animate([0, -9, 8, -5, 3, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 380, easing: 'ease-out' })
}
