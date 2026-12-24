import { GRID as G, type Maps } from './net'

/*
 * From what the network saw to the four corners of the page. It answers on a grid
 * of 64, so this is where the page is and not yet exactly where: `edges.ts` goes on
 * from here, in the photograph itself.
 */
export interface Point { x: number; y: number }
/** Four corners, one after another around the page. In parts of the picture, 0 to 1. */
export type Quad = [Point, Point, Point, Point]

export const crossing = (a: Point, b: Point, c: Point, d: Point): Point | null => {
  const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y, k = ux * vy - uy * vx
  if (Math.abs(k) < 1e-6) return null
  const t = ((c.x - a.x) * vy - (c.y - a.y) * vx) / k
  return { x: a.x + ux * t, y: a.y + uy * t }
}
const turn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
export const isConvex = (q: Point[]) => { const s = q.map((p, i) => turn(p, q[(i + 1) % 4], q[(i + 2) % 4])); return s.every(v => v > 1e-6) || s.every(v => v < -1e-6) }
const middle = (q: Point[]) => ({ x: q.reduce((s, p) => s + p.x, 0) / q.length, y: q.reduce((s, p) => s + p.y, 0) / q.length })
/** Around the page the way a clock goes, beginning with the corner nearest the top left. */
export function inOrder(q: Point[]): Quad {
  const c = middle(q), r = [...q].sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x))
  const first = r.reduce((best, p, i) => p.x + p.y < r[best].x + r[best].y ? i : best, 0)
  return [0, 1, 2, 3].map(i => r[(first + i) % 4]) as Quad
}

/** A map between its spots, whose middles are at .5 */
export function at(m: Float32Array, x: number, y: number) {
  const u = Math.min(G - 1.001, Math.max(0, x - .5)), v = Math.min(G - 1.001, Math.max(0, y - .5)), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * G + i
  return (m[k] * (1 - a) + m[k + 1] * a) * (1 - b) + (m[k + G] * (1 - a) + m[k + G + 1] * a) * b
}
/**
 * The two directions of the sides, as a camera at the middle of a photograph of `w` by
 * `h` sees them, before it is known how strong the lens is (Zhang and He, 2007).
 */
export function directions(quad: Point[], w: number, h: number): [number[], number[]] {
  const [m1, m2, m4, m3] = quad.map(p => [p.x * w - w / 2, p.y * h - h / 2, 1])
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3), k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2)
  return [m2.map((v, i) => k2 * v - m1[i]), m3.map((v, i) => k3 * v - m1[i])]
}
/**
 * How far this is from anything that a rectangle can look like: 0 when it can be one,
 * under some usual lens, and else how much its sides are off a right angle. The
 * sides of two sheets that lie on each other make a shape that no sheet has.
 */
export function skew(quad: Point[], w: number, h: number): number {
  const [a, b] = directions(quad, w, h), big = Math.max(w, h)
  const [wide, long] = [.65 * big, 1.3 * big].map(f => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] * f * f) / (Math.hypot(a[0], a[1], a[2] * f) * Math.hypot(b[0], b[1], b[2] * f)))
  return wide * long <= 0 ? 0 : Math.min(Math.abs(wide), Math.abs(long)) || 0
}
/** What a real sheet is off at the most, as it is never quite flat and a lens never quite even */
const SQUARE = .015
const STEPS = 24
/** How much border there is under each side */
const sides = (q: Point[], border: Float32Array, out = .5) => q.map((a, i) => {
  const b = q[(i + 1) % 4]
  let sum = 0
  for (let k = 0; k < STEPS; k++) {
    const t = .03 + .94 * k / (STEPS - 1), x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t
    // What is out of the picture is not held against it: a page that goes on out of the photograph has no border there
    sum += x > .3 && y > .3 && x < G - .3 && y < G - .3 ? at(border, x, y) : out
  }
  return sum / STEPS
})
/** What the shape and the page have in common, out of all that is either */
function cover(q: Point[], page: Float32Array, whole: number) {
  const s = Math.sign(turn(q[0], q[1], q[2]))
  let both = 0, inside = 0
  for (let j = 0; j < G; j++) {
    // Every side cuts the row at one place: what is left between them is inside
    let from = 0, to = G
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], dx = (b.x - a.x) * s, dy = (b.y - a.y) * s, c = dx * (j + .5 - a.y) + dy * a.x
      if (dy > 1e-9) to = Math.min(to, c / dy); else if (dy < -1e-9) from = Math.max(from, c / dy); else if (c <= 0) to = 0
    }
    for (let i = Math.max(0, Math.ceil(from - .5)); i < G && i + .5 < to; i++) { both += page[j * G + i]; inside++ }
  }
  return both / (whole + inside - both + 1e-6)
}

/** The outline of the largest piece of page, as the corners of a string pulled tight around it. */
function outline(page: Float32Array): Point[] | null {
  const seen = new Uint8Array(G * G)
  let best: number[] = []
  for (let s = 0; s < G * G; s++) {
    if (seen[s] || page[s] <= .5) continue
    const part = [s]
    seen[s] = 1
    for (let k = 0; k < part.length; k++) {
      const p = part[k], x = p % G
      for (const n of [x ? p - 1 : -1, x < G - 1 ? p + 1 : -1, p - G, p + G]) if (n >= 0 && n < G * G && !seen[n] && page[n] > .5) { seen[n] = 1; part.push(n) }
    }
    if (part.length > best.length) best = part
  }
  if (best.length < G * G * .02) return null
  const points = best.map(p => ({ x: p % G, y: Math.floor(p / G) })).sort((a, b) => a.x - b.x || a.y - b.y), half = (all: Point[]) => {
    const out: Point[] = []
    for (const p of all) { while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop(); out.push(p) }
    return out.slice(0, -1)
  }
  return [...half(points), ...half([...points].reverse())]
}
/** The same outline with fewer corners: none that stood out by less than this */
function simpler(ring: Point[], by: number): Point[] {
  const away = (p: Point, a: Point, b: Point) => { const l = Math.hypot(b.x - a.x, b.y - a.y); return l ? Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / l : Math.hypot(p.x - a.x, p.y - a.y) }
  const cut = (all: Point[]): Point[] => {
    let far = 0, k = 0
    for (let i = 1; i < all.length - 1; i++) { const d = away(all[i], all[0], all[all.length - 1]); if (d > far) { far = d; k = i } }
    return far > by ? [...cut(all.slice(0, k + 1)), ...cut(all.slice(k)).slice(1)] : [all[0], all[all.length - 1]]
  }
  let a = 0, b = 0, far = -1
  ring.forEach((p, i) => ring.forEach((q, j) => { const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2; if (j > i && d > far) { far = d; a = i; b = j } }))
  return [...cut(ring.slice(a, b + 1)).slice(0, -1), ...cut([...ring.slice(b), ...ring.slice(0, a + 1)]).slice(0, -1)]
}
function* fours(n: number) { for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) yield [a, b, c, d] }

/** How far out of the picture a corner may be, in parts of the picture */
const FAR = .6
/**
 * How sure it is, by the sides that are in the picture. Each that is not makes it a
 * little less so, and a page that fills the picture has none to go by.
 */
function certain(q: Point[], border: Float32Array) {
  const none = sides(q, border, 0), all = sides(q, border, 1), seen = none.map((v, i) => ({ part: 1 - all[i] + v, v })).filter(s => s.part > .15).map(s => s.v / s.part), n = seen.length
  return n ? (seen.reduce((a, b) => a + b) / n + Math.min(...seen)) / 2 * (.6 + .1 * n) : .35
}

/** Null when there is no page. `sure` is from 0 to 1. `off` tells how far four corners on the maps are from a rectangle. */
export function findQuad({ page, border, corner }: Maps, off: (q: Point[]) => number = () => 0): { quad: Quad; sure: number } | null {
  const ring = outline(page)
  if (!ring || ring.length < 3) return null
  const whole = page.reduce((a, b) => a + b, 0), tried: Point[][] = []
  // Four sides of the outline, drawn on until they meet: a corner may be hidden, or out of the picture
  for (const by of [.6, 1.2, 2.4]) {
    const plain = simpler(ring, by).map(p => ({ x: p.x + .5, y: p.y + .5 })), c = middle(plain)
    const p = plain.map(v => { const d = Math.max(1, Math.hypot(v.x - c.x, v.y - c.y)); return { x: v.x + (v.x - c.x) / d * .6, y: v.y + (v.y - c.y) / d * .6 } }), n = p.length
    let lines = p.map((_, i) => i)
    if (n > 9) lines = lines.sort((i, j) => Math.hypot(p[(j + 1) % n].x - p[j].x, p[(j + 1) % n].y - p[j].y) - Math.hypot(p[(i + 1) % n].x - p[i].x, p[(i + 1) % n].y - p[i].y)).slice(0, 9).sort((i, j) => i - j)
    for (const four of fours(lines.length)) {
      const q: Point[] = []
      for (let k = 0; k < 4; k++) {
        const a = lines[four[k]], b = lines[four[(k + 1) % 4]], z = (a + 1) % n === b ? p[b] : crossing(p[a], p[(a + 1) % n], p[b], p[(b + 1) % n])
        if (!z || Math.min(z.x, z.y) < -G * FAR || Math.max(z.x, z.y) > G * (1 + FAR)) break
        q.push(z)
      }
      if (q.length === 4) tried.push(q)
    }
  }
  // And the corners that it saw
  const peaks: Array<Point & { v: number }> = []
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const v = corner[y * G + x]
    if (v <= .2) continue
    let top = true, s = 0, sx = 0, sy = 0
    for (let j = Math.max(0, y - 2); j < Math.min(G, y + 3); j++) for (let i = Math.max(0, x - 2); i < Math.min(G, x + 3); i++) { const w = corner[j * G + i]; if (w > v) top = false; s += w; sx += w * (i + .5); sy += w * (j + .5) }
    if (top) peaks.push({ v, x: sx / s, y: sy / s })
  }
  peaks.sort((a, b) => b.v - a.v).splice(7)
  for (const four of fours(peaks.length)) tried.push(inOrder(four.map(i => ({ x: peaks[i].x, y: peaks[i].y }))))

  /** With a side on the photograph's own edge, what is seen is a piece of the page, and that is no rectangle */
  const cut = (q: Point[]) => { const none = sides(q, border, 0); return sides(q, border, 1).some((v, i) => v - none[i] > .6) }
  const score = (q: Point[]) => {
    const s = sides(q, border), c = q.reduce((sum, p) => sum + (p.x > 0 && p.y > 0 && p.x < G && p.y < G ? at(corner, p.x, p.y) : .3), 0) / 4
    return (s[0] + s[1] + s[2] + s[3]) / 4 + .5 * Math.min(...s) + .35 * c + 1.5 * cover(q, page, whole) - (cut(q) ? .1 : 2 * Math.min(.2, Math.max(0, off(q) - SQUARE)))
  }
  let best: Point[] | null = null, top = -1
  for (const q of tried) if (isConvex(q)) { const s = score(q); if (s > top) { top = s; best = q } }
  if (!best) return null
  for (const step of [1, .5, .25, .12]) for (let round = 0, moved = true; round < 4 && moved; round++) {
    moved = false
    for (let i = 0; i < 4; i++) for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const q: Point[] = best.map((p, k) => k === i ? { x: p.x + dx, y: p.y + dy } : p), s = isConvex(q) ? score(q) : -1
      if (s > top) { top = s; best = q; moved = true }
    }
  }
  return { quad: inOrder(best.map(p => ({ x: p.x / G, y: p.y / G }))), sure: cover(best, page, whole) * certain(best, border) }
}
