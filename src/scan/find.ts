import { beyond } from './beyond'
import { sharpen, type Border, type Picture } from './edges'
import { at, findQuad, skew, type Quad } from './fit'
import { shrink, type Part } from './flat'
import { GRID, SIDE, type Net } from './net'

export type Found = { quad: Quad; sure: number } | null

const ALL: Part = { x: 0, y: 0, w: 1, h: 1 }
type Three = [Float32Array, Float32Array, Float32Array]
/** Four corners out of what the network said of a part of a picture, whose sides are `w` and `h` */
const found = ([page, border, corner]: Three, part: Part, w: number, h: number) =>
  findQuad({ page, border, corner }, q => skew(q.map(p => ({ x: part.x + p.x / GRID * part.w, y: part.y + p.y / GRID * part.h })), w, h))

/** Where the page is, in a picture that is as small as the network wants it. `shape` is its width by its height before that. */
export const lookAt = (small: Uint8ClampedArray, net: Net, shape: number): Found => found(net(small), ALL, shape, 1)

/** The part of the picture that holds the page and a margin around it */
function around(q: Quad, by: number): Part {
  const xs = q.map(p => p.x), ys = q.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), mx = (x1 - x0) * by, my = (y1 - y0) * by
  const x = Math.max(0, x0 - mx), y = Math.max(0, y0 - my)
  return { x, y, w: Math.min(1, x1 + mx) - x, h: Math.min(1, y1 + my) - y }
}

/** The picture and its answer turned over: bit 1 left to right, bit 2 top to bottom, bit 4 rows to columns */
const turned = (n: number, t: number) => (x: number, y: number) => {
  if (t & 1) x = n - 1 - x
  if (t & 2) y = n - 1 - y
  return t & 4 ? x * n + y : y * n + x
}
/** What the network says on the whole of four looks, each with the picture turned another way. What it only guesses comes out different. */
function manyLooks(small: Uint8ClampedArray, net: Net): Three {
  const sum: Three = [new Float32Array(GRID * GRID), new Float32Array(GRID * GRID), new Float32Array(GRID * GRID)], e = new Uint8ClampedArray(small.length)
  for (const t of [0, 3, 4, 7]) {
    const from = turned(SIDE, t), to = turned(GRID, t)
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) { const a = from(x, y) * 4, b = (y * SIDE + x) * 4; e[b] = small[a]; e[b + 1] = small[a + 1]; e[b + 2] = small[a + 2] }
    const said = net(e)
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) { const k = to(x, y); for (let n = 0; n < 3; n++) sum[n][k] += said[n][y * GRID + x] / 4 }
  }
  return sum
}
const MARGIN = .14
/** What the network said of a part of the photograph, for any place in the photograph */
const over = (map: Float32Array, part: Part): Border => (x, y) => at(map, (x - part.x) / part.w * GRID, (y - part.y) / part.h * GRID)
const share = (pic: Picture, part: Part) => Math.max(part.w * pic.width, part.h * pic.height) / Math.max(pic.width, pic.height)
/** The border of a page whose corners are known, as it is seen from near, and what part of the photograph that is */
export function borderNear(pic: Picture, quad: Quad, net: Net): { part: number; border: Border } {
  const near = around(quad, MARGIN)
  return { part: share(pic, near), border: over(manyLooks(shrink(pic, SIDE, SIDE, near).data, net)[1], near) }
}

/**
 * The page in a photograph, as exactly as the photograph allows. First where it is
 * about, then again from nearer, where a sheet that lies on other sheets shows its
 * edge. From near, a picture that is printed on the page can look like the page, so
 * both looks count alike. Then along the edges themselves, no further than the
 * looks can be wrong: beyond that lies the edge of something else.
 */
export function exactly(pic: Picture, net: Net): Found {
  const look = (part: Part) => manyLooks(shrink(pic, SIDE, SIDE, part).data, net), far = look(ALL)
  const { width: w, height: h } = pic, middle: Part = { x: .15, y: .15, w: .7, h: .7 }
  let part = ALL, best = found(far, ALL, w, h), border = over(far[1], ALL)
  if (best || (best = found(look(part = middle), middle, w, h))) {
    const q = best.quad.map(p => ({ x: part.x + p.x * part.w, y: part.y + p.y * part.h })) as Quad, near = around(q, MARGIN), said = look(near)
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) for (let n = 0; n < 3; n++) {
      const k = y * GRID + x
      said[n][k] = (said[n][k] + at(far[n], (near.x + (x + .5) / GRID * near.w) * GRID, (near.y + (y + .5) / GRID * near.h) * GRID)) / 2
    }
    const both = found(said, near, w, h)
    if (both) { best = both; part = near; border = over(said[1], near) }
  }
  if (!best) return null
  const quad = best.quad.map(p => ({ x: part.x + p.x * part.w, y: part.y + p.y * part.h })) as Quad
  return { quad: beyond(sharpen(pic, quad, share(pic, part), border, best.sure), w, h), sure: best.sure }
}
