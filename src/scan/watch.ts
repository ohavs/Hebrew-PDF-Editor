import type { Quad } from './fit'
import type { Found } from './find'

/**
 * Whether a photograph is to be cut by this. More is asked for where the page goes on
 * out of the photograph: a line that is printed on it is then easily taken for its
 * side, and what lies beyond would be lost without a word.
 */
export const trusted = (f: Found): f is NonNullable<Found> => !!f && f.sure > (f.quad.some(p => Math.min(p.x, p.y, 1 - p.x, 1 - p.y) < .01) ? .45 : .35)

/** What to tell whoever holds the camera. */
export type Say = 'none' | 'cut' | 'far' | 'move' | 'hold' | 'next' | 'ready'

const apart = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)))
const area = (q: Quad) => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p.x * n.y - n.x * p.y }, 0)) / 2

/** Follows the page from one look to the next, and knows when it has been still for long enough. */
export class Watch {
  /** Where the page is now */
  quad: Quad | null = null
  /** Where it was when it became still, and since when */
  private from: Quad | null = null
  private since = 0
  private looks = 0
  private missed = 0
  /** Where it was when the last picture was taken. The same page is not taken twice. */
  private last: Quad | null = null
  private moved = 0
  private good = false
  /** How long it has to be still, in ms, and how much a hand may shake */
  private long = 850
  private shake = .016

  see(found: Found, now: number, auto: boolean): { say: Say; shoot: boolean } {
    const no = (say: Say) => { this.good = false; this.from = null; return { say, shoot: false } }
    if (!found || found.sure < .45) {
      // One look that fails does not put the outline out
      if (++this.missed > 3) { this.quad = null; this.from = null; if (this.last && ++this.moved > 2) this.last = null }
      return this.quad ? { say: 'move', shoot: false } : no('none')
    }
    this.missed = 0
    const q = found.quad
    this.quad = q
    if (this.last) {
      this.moved = apart(q, this.last) > .06 ? this.moved + 1 : 0
      if (this.moved < 3) return no('next')
      this.last = null
    }
    if (q.some(p => Math.min(p.x, p.y, 1 - p.x, 1 - p.y) < .004)) return no('cut')
    if (area(q) < .16) return no('far')
    if (found.sure < .55) return no('move')
    if (!this.from || apart(q, this.from) > this.shake) { this.from = q; this.since = now; this.looks = 0; this.good = true; return { say: 'move', shoot: false } }
    this.looks++
    return { say: 'hold', shoot: auto && this.looks > 3 && now - this.since > this.long }
  }
  /** How much of the time to be still has passed, 0 to 1 */
  still(now: number) { return this.good && this.from ? Math.min(1, (now - this.since) / this.long) : 0 }
  taken() { this.last = this.quad; this.moved = 0; this.from = null; this.good = false }
}
