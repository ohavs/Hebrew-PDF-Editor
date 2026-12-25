import type { Picture } from '../scan/edges'

/** A line that is drawn, not written: of a table, or under a word. In dots. */
export interface Rule { x0: number; y0: number; x1: number; y1: number }

/** How much of the picture's side a line has to be long. A letter's own strokes are shorter, but the roofs of Hebrew letters nearly touch: those have legs, so a line is thin nearly all along. */
const LONG = .045
/**
 * The picture without the lines that are drawn on it. A thin line of a table is taken
 * for a part of the words beside it, and then the whole row is misread. Where a letter
 * crosses a line, the letter stays.
 */
export function withoutRules({ data, width: w, height: h }: Picture, short = LONG): { picture: Picture; rules: Rule[] } {
  const N = w * h, tone = new Uint8Array(N), bins = new Uint32Array(256), out = data.slice(), rules: Rule[] = []
  for (let i = 0; i < N; i++) bins[tone[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 151 + data[i * 4 + 2] * 28) >> 8]++
  let paper = 255
  for (let left = N * .3; paper > 0; paper--) if ((left -= bins[paper]) <= 0) break
  const dark = paper - 38, thick = Math.max(3, Math.round(Math.max(w, h) * .0034))
  // A line that words stand on touches most of their letters, but under it there is nothing, and between them it is as thick as elsewhere
  const under = (from: number, long: number, b: number, through: (at: number, b: number) => number[]) => {
    const free: number[][] = []
    let foot = 0
    for (let k = 0; k < 80; k++) {
      const [up, down] = through(b * w + from + Math.floor((k + .5) / 80 * long), b)
      if (down >= thick) foot++; else if (up + down < thick) free.push([up, down])
    }
    if (foot > 12 || free.length < 20) return null
    const [up, down] = [0, 1].map(i => free.map(f => f[i]).sort((a, b) => a - b)[free.length >> 1])
    return up + down < thick * .6 && free.filter(f => Math.abs(f[0] - up) < 2 && Math.abs(f[1] - down) < 2).length > free.length * .8 ? { up, down } : null
  }
  // Once along the rows and once along the columns: `a` runs along the line, `b` across it
  for (const [A, B, da, db] of [[w, h, 1, w], [h, w, w, 1]]) {
    const least = A * short, through = (at: number, b: number) => {
      let up = 0, down = 0
      while (up <= thick && b - up - 1 >= 0 && tone[at - (up + 1) * db] < dark) up++
      while (down <= thick && b + down + 1 < B && tone[at + (down + 1) * db] < dark) down++
      return [up, down]
    }
    for (let b = 0; b < B; b++) for (let a = 0, from = -1, last = -9, count = 0; a <= A; a++) {
      const on = a < A && tone[b * db + a * da] < dark
      if (on) { if (from < 0) { from = a; count = 0 } last = a; count++; continue }
      if (from < 0 || (a < A && a - last < 3)) continue
      const long = last - from + 1
      if (long >= least && count > long * .9) {
        let thin = 0
        for (let k = 0; k < 40; k++) { const p = from + Math.floor((k + .5) / 40 * long), [up, down] = through(b * db + p * da, b); if (up + down < thick) thin++ }
        if (thin > 35) {
          for (let p = from; p <= last; p++) {
            const at = b * db + p * da, [up, down] = through(at, b)
            if (up + down < thick) for (let k = -up - 1; k <= down + 1; k++) if (b + k >= 0 && b + k < B) { const i = (at + k * db) * 4; out[i] = out[i + 1] = out[i + 2] = paper }
          }
          rules.push(da === 1 ? { x0: from, x1: last, y0: b, y1: b } : { x0: b, x1: b, y0: from, y1: last })
        } else {
          const line = da === 1 && count > long * .97 ? under(from, long, b, through) : null
          if (line) {
            for (let p = from; p <= last; p++) {
              const [up, down] = through(b * w + p, b)
              // A letter that goes on under the line stays whole
              if (up + down < thick || down < line.down + 2) for (let k = -(up + down < thick ? up + 1 : line.up - 1); k <= down + 1; k++) if (b + k >= 0 && b + k < h) { const i = ((b + k) * w + p) * 4; out[i] = out[i + 1] = out[i + 2] = paper }
            }
            rules.push({ x0: from, x1: last, y0: b, y1: b })
          }
        }
      }
      from = -1
    }
  }
  return { picture: { data: out, width: w, height: h }, rules: joined(rules, thick) }
}

/** One line is found row after row: as one, from its first to its last dot */
function joined(all: Rule[], thick: number): Rule[] {
  const out: Rule[] = []
  for (const r of all) {
    const level = r.y0 === r.y1, same = out.findLast(o => level === o.x1 - o.x0 > o.y1 - o.y0 && r.x0 <= o.x1 + thick && r.x1 >= o.x0 - thick && r.y0 <= o.y1 + thick && r.y1 >= o.y0 - thick)
    if (same) { same.x0 = Math.min(same.x0, r.x0); same.x1 = Math.max(same.x1, r.x1); same.y0 = Math.min(same.y0, r.y0); same.y1 = Math.max(same.y1, r.y1) } else out.push({ ...r })
  }
  return out
}
