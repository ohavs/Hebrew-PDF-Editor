import { useUIStore } from '../store'

/*
 * A pen writes, and the hand that holds it rests on the screen. From the first
 * time a pen is seen, a finger moves the page while a tool draws.
 */
let seen = false, last = -Infinity, down = false, fingers = false

const note = (e: PointerEvent) => {
  if (e.pointerType !== 'pen') return
  seen = true
  last = performance.now()
  if (e.type !== 'pointermove') down = e.type === 'pointerdown'
}
for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) window.addEventListener(t, note, { capture: true, passive: true })

/** The pen writes now, or was only just lifted. */
export const penIsNear = () => down || performance.now() - last < 700
/** The side of the hand, and no finger that wants something. */
export const isHand = (e: { pointerType: string; width: number; height: number }) => e.pointerType === 'touch' && seen && (penIsNear() || Math.max(e.width, e.height) > 60)

let told = false
/** Whether a finger moves the page instead of drawing on it. Said once, with a way out. */
export function fingerMoves(): boolean {
  if (!seen || fingers) return false
  if (!told) useUIStore.getState().addToast('העט כותב, והאצבע מזיזה את הדף', 'info', () => { fingers = true }, 'לכתוב גם באצבע')
  told = true
  return true
}
