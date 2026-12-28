import type { Run } from '../utils/textEdit'

/** A copy lies this far from the first at most, next to the size of the letters */
const NEAR = 0.12
const sizeOf = (r: Run) => r.size ?? 10
const HEBREW = /[\u0590-\u06ff\ufb1d-\ufb4f]/

/** The letters of a run and about where each of them stands. */
function lettersOf(r: Run): Array<{ c: string; x: number }> {
  const all = [...r.str], step = r.width / Math.max(1, all.length), back = HEBREW.test(r.str), out: Array<{ c: string; x: number }> = []
  all.forEach((c, i) => { if (c.trim()) out.push({ c, x: back ? r.x + r.width - (i + 0.5) * step : r.x + (i + 0.5) * step }) })
  return out
}

/**
 * Many programs print words again, a hair to the side, to make them look bold or
 * give them a shadow. On paper they are seen once, and so they are read once. The
 * copy may be cut into other pieces: a line at once, and then word by word.
 * `thick`: what was printed again beside itself, and looks bold.
 */
export function once(all: Run[]): { runs: Run[]; thick: Set<Run> } {
  const rows = new Map<number, Run[]>(), thick = new Set<Run>(), letters = new Map<Run, ReturnType<typeof lettersOf>>()
  const known = (r: Run) => { let l = letters.get(r); if (!l) letters.set(r, l = lettersOf(r)); return l }
  const runs = all.filter(r => {
    // Letters that were made narrow are close to each other
    const size = sizeOf(r), near = Math.min(size * NEAR, r.width / Math.max(1, r.str.length) * 0.35), row = Math.round(r.baseline / 4), end = r.x + r.width
    const under: Run[] = []
    for (const k of [row - 1, row, row + 1]) for (const o of rows.get(k) ?? [])
      if (o.x < end && o.x + o.width > r.x && Math.abs(o.baseline - r.baseline) < near && Math.abs(sizeOf(o) - size) < size * 0.08) under.push(o)
    if (under.length && again(r, under, near)) {
      // Cut into other pieces, only some of them begin or end where the copy does
      for (const o of under) {
        const aside = Math.min(...[o.x - r.x, o.x + o.width - end].map(Math.abs).filter(d => d < near))
        if (aside < near && aside > 0.04 || Math.abs(o.baseline - r.baseline) > 0.04) thick.add(o)
      }
      return false
    }
    const own = rows.get(row)
    if (own) own.push(r); else rows.set(row, [r])
    return true
  })
  return { runs, thick }

  function again(r: Run, under: Run[], near: number): boolean {
    if (under.some(o => o.str === r.str && (Math.abs(o.x - r.x) < near || Math.abs(o.x + o.width - r.x - r.width) < near))) return true
    // Whatever is not covered was not printed before
    const spans = under.map(o => [Math.max(o.x, r.x), Math.min(o.x + o.width, r.x + r.width)]).sort((a, b) => a[0] - b[0])
    let covered = 0, at = r.x
    for (const [from, to] of spans) if (to > at) { covered += to - Math.max(from, at); at = to }
    if (covered < r.width * 0.8) return false
    const left = under.filter(o => o.str !== r.str).flatMap(o => { const slack = near + Math.min(sizeOf(o) * 1.2, Math.max(o.width, r.width) * 0.08); return known(o).map(l => ({ ...l, slack })) }), own = known(r)
    let found = 0
    for (const l of own) {
      let best = -1, gap = Infinity
      for (let i = 0; i < left.length; i++) if (left[i].c === l.c) { const d = Math.abs(left[i].x - l.x); if (d < left[i].slack && d < gap) { gap = d; best = i } }
      if (best >= 0) { found++; left.splice(best, 1) }
    }
    return own.length > 0 && found >= own.length * 0.9
  }
}
