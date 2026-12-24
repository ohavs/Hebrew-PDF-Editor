import type { Rect } from '../store/types'

/** Where nothing is printed along a line, between words and between letters, from left to right, in the page's units. */
export type Gap = [from: number, to: number]

/**
 * Where nothing is printed along a line. `grey` is the page, `dots` to a unit. Only the middle of the
 * line is looked at, where every digit has some of its body and a line under the words has none.
 */
export function gapsOf(grey: { data: Uint8Array; width: number; height: number }, line: Rect, dots: number): Gap[] {
  const { data, width, height } = grey, high = line.height
  const x0 = Math.max(0, Math.floor((line.x - high) * dots)), x1 = Math.min(width, Math.ceil((line.x + line.width + high) * dots))
  const y0 = Math.max(0, Math.round((line.y + high * .28) * dots)), y1 = Math.min(height, Math.round((line.y + high * .76) * dots))
  if (x1 <= x0 || y1 <= y0) return []
  const counts = new Uint32Array(256)
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) counts[data[y * width + x]]++
  let paper = 0
  // The paper is the shade there is most of, with the ones beside it
  for (let v = 0, most = 0; v < 256; v++) { let n = 0; for (let k = Math.max(0, v - 6); k <= Math.min(255, v + 6); k++) n += counts[k]; if (n > most) { most = n; paper = v } }
  const out: Gap[] = []
  let from = -1
  for (let x = x0; x <= x1; x++) {
    let ink = x === x1
    for (let y = y0; y < y1 && !ink; y++) ink = Math.abs(data[y * width + x] - paper) > 46
    if (!ink) { if (from < 0) from = x } else if (from >= 0) { if (x - from > 1) out.push([from / dots, x / dots]); from = -1 }
  }
  return out
}

/**
 * The part of a line that a word takes, a little too much sooner than a little too little. `from` and `to` are
 * where it is thought to be: a file says where a line begins and ends, and between them the letters are put by guess.
 * In a scan the end of a line may be a guess too, and then print goes on right after it.
 */
export function snapped(line: Rect, from: number, to: number, gaps: Gap[]): Rect {
  const high = line.height, far = high * .9, away = ([a, b]: Gap, x: number) => Math.max(a - x, x - b, 0), room = ([a, b]: Gap) => Math.min((b - a) * .45, high * .12)
  // Of the gaps between words the nearest; where there is none about, the word goes on, and it ends at the next one
  const between = gaps.filter(g => g[1] - g[0] >= high * .14), near = (x: number, fits: (g: Gap) => boolean) => between.filter(g => fits(g) && away(g, x) <= far).sort((g, h) => away(g, x) - away(h, x))[0]
  const mid = (from + to) / 2, left = near(from, g => g[1] < mid) ?? between.filter(g => g[1] <= from).pop(), right = near(to, g => g[0] > mid) ?? between.find(g => g[0] >= to)
  const ends = (x: number, edge: number, out: number) => Math.abs(x - edge) < .5 && (!gaps.length || gaps.some(g => away(g, x + out * high * .06) <= high * .06))
  const first = ends(from, line.x, -1), last = ends(to, line.x + line.width, 1)
  const a = first ? from - high * .08 : left ? left[1] - room(left) : from - high * .3, b = last ? to + high * .08 : right ? right[0] + room(right) : to + high * .3
  return { x: a, y: line.y + high * .06, width: b - a, height: high * .92 }
}
