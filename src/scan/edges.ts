import { unseen } from './beyond'
import { crossing, inOrder, type Point, type Quad } from './fit'

/** A picture as numbers: red, green, blue and one unused, row after row. */
export interface Picture { data: Uint8ClampedArray; width: number; height: number }

const STEPS = 60, REACH = 1.1 / 64, WIDER = 1.3 / 64, WIDEST = 2.6 / 64
/** How likely the border of the page is at a place in the photograph, by the network */
export type Border = (x: number, y: number) => number
/** What a change in the picture counts for where the network sees no border at all */
const LEAST = .15
/** How far along the side each step is. The corners themselves are left out: another side is there as well. */
const F = Float32Array.from({ length: STEPS }, (_, k) => .04 + .92 * k / (STEPS - 1))

/** A side of the page and what is around it: how much the picture changes at each step along it, at each of M places across it. */
interface Strip { a: Point; b: Point; out: Point; n: number; M: number; ways: Float32Array[] }

function strip({ data, width: w, height: h }: Picture, a: Point, b: Point, middle: Point, R: number, border?: Border): Strip {
  const wide = Math.max(2, Math.round(Math.max(w, h) / 400)), n = Math.ceil(R), N = 2 * (n + wide) + 1, M = 2 * n + 1, len = Math.hypot(b.x - a.x, b.y - a.y) || 1, u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len }
  const s = (middle.x - a.x) * -u.y + (middle.y - a.y) * u.x > 0 ? -1 : 1, out = { x: -u.y * s, y: u.x * s }
  // The picture across the side, a little spread along it against letters and grain
  const across = new Float32Array(STEPS * (N + 1) * 3), ways = Array.from({ length: 6 }, () => new Float32Array(STEPS * M))
  for (let k = 0; k < STEPS; k++) {
    const t = F[k] * len, row = k * (N + 1) * 3
    for (let j = 0; j < N; j++) {
      const off = j - n - wide
      let r = 0, g = 0, l = 0
      for (let e = 0; e < 5; e++) {
        const d = t + (e / 4 - .5) * len * .92 / STEPS, x = Math.min(w - 1.001, Math.max(0, a.x + u.x * d + out.x * off)), y = Math.min(h - 1.001, Math.max(0, a.y + u.y * d + out.y * off))
        const i = x | 0, q = y | 0, fx = x - i, fy = y - q, at = (q * w + i) * 4, dn = at + w * 4, w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy
        r += data[at] * w0 + data[at + 4] * w1 + data[dn] * w2 + data[dn + 4] * w3
        g += data[at + 1] * w0 + data[at + 5] * w1 + data[dn + 1] * w2 + data[dn + 5] * w3
        l += data[at + 2] * w0 + data[at + 6] * w1 + data[dn + 2] * w2 + data[dn + 6] * w3
      }
      // Kept as running sums, so the mean of any stretch is one subtraction
      const now = row + (j + 1) * 3
      across[now] = across[now - 3] + r / 5; across[now + 1] = across[now - 2] + g / 5; across[now + 2] = across[now - 1] + l / 5
    }
    for (let m = 0; m < M; m++) {
      const x = a.x + u.x * t + out.x * (m - n), y = a.y + u.y * t + out.y * (m - n)
      if (x <= 1 || x >= w - 2 || y <= 1 || y >= h - 2) continue
      const z = row + m * 3, d = [0, 1, 2].map(q => (across[z + (2 * wide + 1) * 3 + q] - across[z + (wide + 1) * 3 + q] - across[z + wide * 3 + q] + across[z + q]) / wide)
      // One way of changing for the whole side: lighter or darker, warmer or colder
      const by = [(d[0] + d[1] + d[2]) / 3, d[0] - (d[1] + d[2]) / 2, d[2] - d[1]], likely = border ? LEAST + (1 - LEAST) * Math.min(1, 1.4 * border(x / w, y / h)) : 1
      by.forEach((v, q) => { ways[q * 2][k * M + m] = v > 0 ? v / (v + 6) * likely : 0; ways[q * 2 + 1][k * M + m] = v < 0 ? -v / (6 - v) * likely : 0 })
    }
  }
  return { a, b, out, n, M, ways }
}
/** Each step a little of the ones beside it */
function soften(g: Float32Array, M: number) {
  const soft = new Float32Array(g.length)
  for (let k = 0; k < STEPS; k++) for (let m = 0; m < M; m++) soft[k * M + m] = (g[Math.max(0, k - 1) * M + m] + g[k * M + m] + g[Math.min(STEPS - 1, k + 1) * M + m]) / 3
  return soft
}
/** Where exactly it changes at each step, near where it was found, and how surely */
function middles(g: Float32Array, M: number, near: (k: number) => number) {
  const ys = new Float32Array(STEPS), ws = new Float32Array(STEPS)
  for (let k = 0; k < STEPS; k++) {
    const base = near(k)
    let sw = 0, sy = 0
    for (let m = Math.max(0, Math.floor(base - 6)); m < Math.min(M, base + 7); m++) { const v = g[k * M + m] ** 2 * Math.exp(-(((m - base) / 1.6) ** 2) / 2); sw += v; sy += v * m }
    ys[k] = sw > 1e-3 ? sy / sw : base
    ws[k] = sw
  }
  return { ys, ws }
}
/** The sum of `shapes` that goes through the most of the places. No stray one can pull it away. */
function through(ys: Float32Array, ws: Float32Array, shapes: Array<(f: number) => number>, first: number[]): number[] {
  const n = shapes.length, S = shapes.map(s => Float32Array.from(F, s))
  let c = first
  for (let round = 0; round < 6; round++) {
    const A = Array.from({ length: n }, (_, i) => { const r = new Array(n + 1).fill(0); r[i] = 1e-3; r[n] = 1e-3 * first[i]; return r as number[] })
    for (let k = 0; k < STEPS; k++) {
      const off = ys[k] - c.reduce((s, v, i) => s + v * S[i][k], 0), v = round ? ws[k] / (1 + (off / .5) ** 2) : ws[k]
      for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += v * S[i][k] * S[j][k]; A[i][n] += v * S[i][k] * ys[k] }
    }
    for (let i = 0; i < n; i++) for (let r = i + 1; r < n; r++) { const k = A[r][i] / A[i][i]; for (let j = i; j <= n; j++) A[r][j] -= k * A[i][j] }
    c = new Array(n).fill(0)
    for (let i = n - 1; i >= 0; i--) c[i] = (A[i][n] - A[i].slice(i + 1, n).reduce((s, v, j) => s + v * c[i + 1 + j], 0)) / A[i][i]
  }
  return c
}
/** How much changes along a path across the strip */
function along(soft: Float32Array, M: number, path: (f: number) => number) {
  let sum = 0
  for (let k = 0; k < STEPS; k++) { const v = Math.min(M - 1.001, Math.max(0, path(F[k]))), q = v | 0, r = v - q, z = k * M + q; sum += soft[z] * (1 - r) + soft[z + 1] * r }
  return sum / STEPS
}
const one = () => 1, slope = (f: number) => f, bow = (f: number) => 4 * f * (1 - f), wave = (f: number) => 10 * f * (1 - f) * (1 - 2 * f)

/** The straight line on which the picture changes most: how far out it is at the beginning of the side and at its end. */
function straight({ n, M, ways }: Strip, R: number): [number, number] | null {
  const near = Float32Array.from({ length: M }, (_, m) => Math.exp(-(((m - n) / (R * .75)) ** 2) / 4))
  let top = .12, from = -1, to = -1, by = ways[0]
  for (const g of ways) {
    const soft = soften(g, M)
    for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) { const v = along(soft, M, f => i + (j - i) * f) * near[i] * near[j]; if (v > top) { top = v; from = i; to = j; by = g } }
  }
  if (from < 0) return null
  const { ys, ws } = middles(by, M, k => from + (to - from) * F[k]), [c0, c1] = through(ys, ws, [one, slope], [from, to - from])
  return [c0 - n, c0 + c1 - n]
}
/** The same for a sheet that does not lie flat, whose side is an arc or a wave. Null when a straight line does as well. */
function curved({ n, M, ways }: Strip, least: number): [number, number, number, number] | null {
  let best = 0, path: number[] = [], by = ways[0]
  const STEEP = 2
  for (const g of ways) {
    const soft = soften(g, M), sum = new Float32Array(STEPS * M), from = new Int8Array(STEPS * M)
    for (let m = 0; m < M; m++) sum[m] = soft[m]
    for (let k = 1; k < STEPS; k++) for (let m = 0; m < M; m++) {
      let top = -1, d0 = 0
      for (let d = -STEEP; d <= STEEP; d++) { if (m + d < 0 || m + d >= M) continue; const v = sum[(k - 1) * M + m + d] - .03 * d * d; if (v > top) { top = v; d0 = d } }
      sum[k * M + m] = top + soft[k * M + m]
      from[k * M + m] = d0
    }
    let at = 0
    for (let m = 1; m < M; m++) if (sum[(STEPS - 1) * M + m] > sum[(STEPS - 1) * M + at]) at = m
    if (sum[(STEPS - 1) * M + at] <= best) continue
    best = sum[(STEPS - 1) * M + at]
    by = g
    path = new Array(STEPS)
    for (let k = STEPS - 1; k >= 0; k--) { path[k] = at; at += from[k * M + at] }
  }
  if (best / STEPS < .25) return null
  const { ys, ws } = middles(by, M, k => path[k]), line = through(ys, ws, [one, slope], [n, 0]), c = through(ys, ws, [one, slope, bow, wave], [line[0], line[1], 0, 0])
  const off = Math.max(...Array.from(F, f => Math.abs(c[2] * bow(f) + c[3] * wave(f)))), soft = soften(by, M), on = along(soft, M, f => c[0] + c[1] * f + c[2] * bow(f) + c[3] * wave(f))
  let fits = 0
  for (let k = 0; k < STEPS; k++) if (ws[k] > .02 && Math.abs(ys[k] - c[0] - c[1] * F[k] - c[2] * bow(F[k]) - c[3] * wave(F[k])) < least * 1.4) fits++
  if (off < least || fits < STEPS * .6 || on < .25 || on < along(soft, M, f => line[0] + line[1] * f) * 1.2) return null
  return [c[0] - n, c[0] + c[1] - n, c[2], c[3]]
}

const centre = (p: Point[]) => ({ x: (p[0].x + p[1].x + p[2].x + p[3].x) / 4, y: (p[0].y + p[1].y + p[2].y + p[3].y) / 4 })
/**
 * Slides each side of the page to where the photograph really changes, to parts of
 * a pixel. `quad` is right to about one part in a hundred of what was looked at, which
 * is `part` of the photograph; so is what is searched. Less is searched when it is
 * less `sure`: then there are other sheets, whose edges can be the stronger ones.
 */
export function sharpen(pic: Picture, quad: Quad, part = 1, border?: Border, sure = 1): Quad {
  const { width: w, height: h } = pic, big = Math.max(w, h), reach = big * part * (.3 + .7 * Math.min(1, Math.max(0, (sure - .5) / .3)))
  let p: Point[] = quad.map(q => ({ x: q.x * w, y: q.y * h }))
  // Where the page goes on out of the photograph, its side is the photograph's own edge, and the print beside it is not to draw it in
  const stays = unseen(p, w, h)
  for (const step of [1, .45]) {
    const R = REACH * reach * step, c = centre(p)
    const lines = p.map((a, side): [Point, Point] => {
      const b = p[(side + 1) % 4], moved = stays[side] ? null : (step < 1 && curved(strip(pic, a, b, c, (border ? WIDEST : WIDER) * reach, border), big / 1000)) || straight(strip(pic, a, b, c, R, border), R), { out } = strip0(a, b, c)
      return moved ? [{ x: a.x + out.x * moved[0], y: a.y + out.y * moved[0] }, { x: b.x + out.x * moved[1], y: b.y + out.y * moved[1] }] : [a, b]
    })
    p = p.map((old, i) => { const [a, b] = lines[(i + 3) % 4], [c1, d] = lines[i], z = crossing(a, b, c1, d); return z && Math.hypot(z.x - old.x, z.y - old.y) <= 4 * R ? z : old })
  }
  return inOrder(p.map(q => ({ x: q.x / w, y: q.y / h })))
}
const strip0 = (a: Point, b: Point, c: Point) => { const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, x = -(b.y - a.y) / len, y = (b.x - a.x) / len, s = (c.x - a.x) * x + (c.y - a.y) * y > 0 ? -1 : 1; return { out: { x: x * s, y: y * s } } }

/** How far a side is from the straight line between its corners, `f` of the way along it. In parts of the photograph. */
export type Bend = (f: number) => Point
/** The sides of a sheet that does not lie flat. Null for a straight one. */
export function bends(pic: Picture, quad: Quad, part = 1, border?: Border): Array<Bend | null> {
  const { width: w, height: h } = pic, big = Math.max(w, h), p = quad.map(q => ({ x: q.x * w, y: q.y * h })), c = centre(p)
  return p.map((a, i) => {
    const s = strip(pic, a, p[(i + 1) % 4], c, (border ? WIDEST : WIDER) * big * part, border), found = curved(s, big / 1000)
    // The corners stay where they are: they were found with this in mind, or put there by hand
    if (!found || Math.max(Math.abs(found[0]), Math.abs(found[1])) > big / 150) return null
    return f => { const d = found[2] * bow(f) + found[3] * wave(f); return { x: s.out.x * d / w, y: s.out.y * d / h } }
  })
}
