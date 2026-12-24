import { inOrder, type Point, type Quad } from './fit'

type V = [number, number, number]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

/** Which sides are the photograph's own edge, or beyond it: there the page goes on, and its side is not seen. In dots. */
export function unseen(p: Point[], w: number, h: number): boolean[] {
  const rim = Math.max(w, h) * .008
  return p.map((a, i) => { const b = p[(i + 1) % 4]; return Math.max(a.x, b.x) < rim || Math.max(a.y, b.y) < rim || Math.min(a.x, b.x) > w - rim || Math.min(a.y, b.y) > h - rim })
}

/** What is left of a shape inside the photograph */
function inside(p: Point[], w: number, h: number): Point[] {
  for (const d of [(q: Point) => q.x, (q: Point) => w - q.x, (q: Point) => q.y, (q: Point) => h - q.y]) p = p.flatMap((a, i) => {
    const b = p[(i + 1) % p.length], da = d(a), db = d(b), t = da / (da - db)
    return [...da >= 0 ? [a] : [], ...da >= 0 !== db >= 0 ? [{ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }] : []]
  })
  return p
}

/**
 * A page that goes on out of the photograph, with its unseen sides where they could be.
 * The photograph's edge crosses the page anyhow, and drawn as a side of it the lines of
 * text would lean. So from the sides that are seen it is worked out how the sheet lies
 * before a usual lens, as little from the side as they allow, and each unseen side is
 * drawn as the sheet lies, just far enough to lose nothing. What is beyond the
 * photograph is white in the end.
 */
export function beyond(quad: Quad, w: number, h: number): Quad {
  const p = quad.map(q => ({ x: q.x * w, y: q.y * h })), gone = unseen(p, w, h), piece = inside(p, w, h)
  if (!gone.includes(true) || !gone.includes(false) || piece.length < 3) return quad
  const f = .8 * Math.max(w, h), ray = (q: Point): V => [(q.x - w / 2) / f, (q.y - h / 2) / f, 1], line = p.map((a, i) => unit(cross(ray(a), ray(p[(i + 1) % 4]))))
  // Which way each side runs in space, for a sheet that leans by a and b
  const runs = (a: number, b: number) => line.map(l => unit(cross(l, [a, b, 1])))
  const wrong = (a: number, b: number) => {
    const d = runs(a, b)
    // An error of a degree in a side must not pass for a photograph taken well from the side
    let sum = .05 * (a * a + b * b)
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (!gone[i] && !gone[j]) { const c = dot(d[i], d[j]) ** 2; sum += j - i === 2 ? 1 - c : c }
    return sum
  }
  let a = 0, b = 0, least = wrong(0, 0)
  for (let step = .2; step > 5e-4; step /= 2) for (let k = 0, moved = true; moved && k < 12; k++) {
    moved = false
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const e = wrong(a + x * step, b + y * step); if (e < least) { least = e; a += x * step; b += y * step; moved = true } }
  }
  const n = unit([a, b, 1]), d = runs(a, b), seen = gone.indexOf(false), other = [1, 3].map(k => (seen + k) % 4).find(i => !gone[i])
  // The two ways of the sheet: along the side that is seen, and square to it
  const along = d[seen], ways = [along, unit(cross(n, along))], rays = piece.map(ray), c = rays.reduce((s, r): V => [s[0] + r[0], s[1] + r[1], s[2] + r[2]], [0, 0, 0] as V)
  if (other !== undefined) ways[1] = d[other]
  const all = line.map((l, i) => {
    if (!gone[i]) return l
    const way = ways[(i - seen + 4) % 2]
    // Through each corner of what is seen: the one that has all of it on one side, away from the middle
    let best = l, far = -Infinity
    for (const r of rays) {
      let m = unit(cross(way, r))
      if (dot(m, c) < 0) m = [-m[0], -m[1], -m[2]]
      const low = Math.min(...rays.map(q => dot(m, q)))
      // Of the two that leave all of it on one side, the one on this side of the page
      const mid = ray({ x: (p[i].x + p[(i + 1) % 4].x) / 2, y: (p[i].y + p[(i + 1) % 4].y) / 2 })
      if (low > -1e-6 && -dot(m, mid) > far) { far = -dot(m, mid); best = m }
    }
    return best
  })
  const out = all.map((l, i) => { const z = cross(all[(i + 3) % 4], l); return { x: z[0] / z[2] * f + w / 2, y: z[1] / z[2] * f + h / 2 } })
  // Seen too much from the side to say
  if (out.some(q => !(q.x > -.7 * w && q.x < 1.7 * w && q.y > -.7 * h && q.y < 1.7 * h))) return quad
  return inOrder(out.map(q => ({ x: q.x / w, y: q.y / h })))
}
