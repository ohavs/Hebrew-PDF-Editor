import type { Point, Quad } from './fit'
import type { Bend, Picture } from './edges'

/** What carries a point of a rectangle, 0 to 1 both ways, to the page in the photograph. */
export function carrier([a, b, c, d]: Quad): (u: number, v: number) => Point {
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y, dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y, k = dx1 * dy2 - dx2 * dy1 || 1e-9
  const g = (sx * dy2 - dx2 * sy) / k, h = (dx1 * sy - sx * dy1) / k
  const m = [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y]
  return (u, v) => { const z = g * u + h * v + 1; return { x: (m[0] * u + m[1] * v + m[2]) / z, y: (m[3] * u + m[4] * v + m[5]) / z } }
}

/** A part of a picture, all in 0 to 1. */
export interface Part { x: number; y: number; w: number; h: number }

const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
/**
 * Width by height of the page as it lies on the table. In a photograph from the side
 * the far end is shorter, so the sides cannot simply be measured: what a lens does to
 * a rectangle is worked back (Zhang and He, 2007). `w` and `h` are the photograph's.
 * How strong the lens is comes out of the picture only when it was taken well from
 * the side. When it does not, a page that would be A4 under some usual lens is A4.
 */
export function proportions(quad: Quad, w: number, h: number): number {
  const [m1, m2, m4, m3] = quad.map(p => [p.x * w - w / 2, p.y * h - h / 2, 1])
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3), k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2)
  const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]), big = Math.max(w, h)
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]), known = Math.min(Math.abs(n2[2]), Math.abs(n3[2])) > .04 && f2 > (.6 * big) ** 2 && f2 < (1.6 * big) ** 2
  const size = (n: number[], f: number) => Math.hypot(n[0] / f, n[1] / f, n[2]), under = (f: number) => size(n2, f) / size(n3, f)
  let r = under(known ? Math.sqrt(f2) : .8 * big)
  if (!known) { const ends = [under(.62 * big), under(1.5 * big)], a4 = [210 / 297, 297 / 210].find(v => v > Math.min(...ends) && v < Math.max(...ends)); if (a4) r = a4 }
  const [a, b, c, d] = quad.map(p => ({ x: p.x * w, y: p.y * h })), plain = (length(a, b) + length(c, d)) / (length(b, c) + length(d, a))
  return Number.isFinite(r) && r > plain / 2.2 && r < plain * 2.2 ? r : plain
}

const MM = 72 / 25.4
/** Sheets that a page nearly in these proportions is taken to be. In millimetres. */
const SHEETS: Array<[number, number, number]> = [[210, 297, .045], [215.9, 279.4, .02], [54, 85.6, .03]]
/** Width and height in points, for a page of these proportions. */
export function sheetFor(ratio: number): [number, number] {
  const tall = Math.min(ratio, 1 / ratio), known = SHEETS.map(([w, h, slack]) => ({ w, h, off: Math.abs(tall / (w / h) - 1) / slack })).sort((a, b) => a.off - b.off)[0]
  // Any other is as long as an A4 page, and a narrow one, like a receipt, no wider than it is in life
  const long = Math.min(297, 110 / tall), [w, h] = known.off <= 1 ? [known.w, known.h] : [long * tall, long]
  return (ratio > 1 ? [h, w] : [w, h]).map(v => v * MM) as [number, number]
}

/** How large the page is in the photograph: more dots than this would be made up. */
export function sizeIn(quad: Quad, w: number, h: number, ratio: number, most: number): [number, number] {
  const [a, b, c, d] = quad.map(p => ({ x: p.x * w, y: p.y * h })), across = Math.max(length(a, b), length(c, d)), down = Math.max(length(b, c), length(d, a))
  const k = Math.min(Math.max(across / ratio, down), most / Math.max(ratio, 1))
  return [Math.max(8, Math.round(k * ratio)), Math.max(8, Math.round(k))]
}

/**
 * The page by itself, seen from straight above. What was out of the photograph is white.
 * `bends` are the sides that are not straight: what is between them follows, the nearer the more.
 */
export function flatten(pic: Picture, quad: Quad, W: number, H: number, bends: Array<Bend | null> = []): Picture {
  const { data, width: w, height: h } = pic, to = carrier(quad), out = new Uint8ClampedArray(W * H * 4).fill(255)
  // For every column and row of the page, how far its two ends are from where a flat page would have them
  const off = [0, 1, 2, 3].map(side => {
    const bend = bends[side], n = side % 2 ? H : W, d = new Float32Array(n * 2)
    if (!bend) return d
    const a = quad[side], b = quad[(side + 1) % 4], l2 = ((b.x - a.x) * w) ** 2 + ((b.y - a.y) * h) ** 2
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n, p = to(side === 1 ? 1 : side === 3 ? 0 : t, side === 0 ? 0 : side === 2 ? 1 : t), o = bend(((p.x - a.x) * (b.x - a.x) * w * w + (p.y - a.y) * (b.y - a.y) * h * h) / l2)
      d[i * 2] = o.x * w; d[i * 2 + 1] = o.y * h
    }
    return d
  }), [up, right, down, left] = off
  for (let y = 0; y < H; y++) {
    const v = (y + .5) / H
    for (let x = 0; x < W; x++) {
      const u = (x + .5) / W, p = to(u, v)
      const px = p.x * w - .5 + up[x * 2] * (1 - v) + down[x * 2] * v + left[y * 2] * (1 - u) + right[y * 2] * u, py = p.y * h - .5 + up[x * 2 + 1] * (1 - v) + down[x * 2 + 1] * v + left[y * 2 + 1] * (1 - u) + right[y * 2 + 1] * u
      if (px < -1 || py < -1 || px > w || py > h) continue
      const cx = Math.min(w - 1.001, Math.max(0, px)), cy = Math.min(h - 1.001, Math.max(0, py)), i = cx | 0, j = cy | 0, fx = cx - i, fy = cy - j
      const at = (j * w + i) * 4, dn = at + w * 4, w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy, k = (y * W + x) * 4
      for (let n = 0; n < 3; n++) out[k + n] = data[at + n] * w0 + data[at + 4 + n] * w1 + data[dn + n] * w2 + data[dn + 4 + n] * w3
    }
  }
  return { data: out, width: W, height: H }
}

/** Smaller, or only a part of it, each dot the mean of all that it covers. */
export function shrink({ data, width: w, height: h }: Picture, W: number, H: number, part: Part = { x: 0, y: 0, w: 1, h: 1 }): Picture {
  const out = new Uint8ClampedArray(W * H * 4).fill(255), left = part.x * w, top = part.y * h, across = part.w * w / W, down = part.h * h / H
  for (let y = 0; y < H; y++) {
    const y0 = Math.min(h - 1, Math.floor(top + y * down)), y1 = Math.min(h, Math.max(y0 + 1, Math.floor(top + (y + 1) * down)))
    for (let x = 0; x < W; x++) {
      const x0 = Math.min(w - 1, Math.floor(left + x * across)), x1 = Math.min(w, Math.max(x0 + 1, Math.floor(left + (x + 1) * across))), k = (y * W + x) * 4
      let r = 0, g = 0, b = 0
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const at = (j * w + i) * 4; r += data[at]; g += data[at + 1]; b += data[at + 2] }
      const n = (y1 - y0) * (x1 - x0)
      out[k] = r / n; out[k + 1] = g / n; out[k + 2] = b / n
    }
  }
  return { data: out, width: W, height: H }
}
