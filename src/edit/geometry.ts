import type { Annotation, Point, Rect } from '../store/types'

/**
 * Where objects are and what moving, stretching and turning does to them.
 * Everything is in page units: CSS pixels at zoom 1, origin top-left, y down.
 */
export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

export const turnOf = (a: Annotation): number => ('rotation' in a && a.rotation) || 0
export const centre = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

/** `p` turned clockwise around `o`. */
export function turn(p: Point, o: Point, deg: number): Point {
  if (!deg) return p
  const a = deg * Math.PI / 180, dx = p.x - o.x, dy = p.y - o.y
  return { x: o.x + dx * Math.cos(a) - dy * Math.sin(a), y: o.y + dx * Math.sin(a) + dy * Math.cos(a) }
}

export function around(points: Point[]): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}
export const corners = (r: Rect): Point[] =>
  [{ x: r.x, y: r.y }, { x: r.x + r.width, y: r.y }, { x: r.x + r.width, y: r.y + r.height }, { x: r.x, y: r.y + r.height }]
export const union = (rects: Rect[]): Rect => around(rects.flatMap(r => [{ x: r.x, y: r.y }, { x: r.x + r.width, y: r.y + r.height }]))
export const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
export const rectOf = (a: Point, b: Point): Rect =>
  ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) })

/** What can be taken hold of: not the cover that a deleted text left, nor the lines of a page that was made here. */
export const isLoose = (a: Annotation) => !a.fixed && !(a.type === 'textbox' && a.gone)

export const isLine = (a: Annotation) => a.type === 'shape' && (a.shape === 'line' || a.shape === 'arrow')
/** The two ends of a line or an arrow. */
export function ends(a: { rect: Rect; points?: [Point, Point] }): [Point, Point] {
  const r = a.rect
  return a.points ?? [{ x: r.x, y: r.y + r.height }, { x: r.x + r.width, y: r.y }]
}

/** How large the pin of a comment is, on screen and in the file. */
export const PIN = 24

/** The object's own box, before it is turned. */
export function frame(a: Annotation): Rect {
  if (a.type === 'draw') return around(a.points)
  if (a.type === 'sticky') return { x: a.position.x, y: a.position.y, width: PIN, height: PIN }
  if (isLine(a)) return around(ends(a as any))
  return a.rect
}
/** The upright box around the object as it is seen. */
export function bounds(a: Annotation): Rect {
  const r = frame(a), deg = turnOf(a)
  return deg ? around(corners(r).map(p => turn(p, centre(r), deg))) : r
}

export function moved(a: Annotation, dx: number, dy: number): Partial<Annotation> {
  const p = (q: Point) => ({ x: q.x + dx, y: q.y + dy })
  if (a.type === 'draw') return { points: a.points.map(p) }
  if (a.type === 'sticky') return { position: p(a.position) }
  const next: any = { rect: { ...a.rect, ...p(a.rect) } }
  if (a.type === 'shape' && a.points) next.points = a.points.map(p)
  if ('quads' in a && a.quads) next.quads = a.quads.map(q => ({ ...q, ...p(q) }))
  return next
}

/** What it takes to make the object fill `to` instead of its present box. */
export function fitted(a: Annotation, to: Rect): Partial<Annotation> {
  const from = frame(a)
  const sx = from.width ? to.width / from.width : 1, sy = from.height ? to.height / from.height : 1
  const p = (q: Point) => ({ x: to.x + (q.x - from.x) * sx, y: to.y + (q.y - from.y) * sy })
  if (a.type === 'draw') return { points: a.points.map(p) }
  if (a.type === 'sticky') return {}
  const next: any = { rect: to }
  if (a.type === 'shape' && a.points) next.points = a.points.map(p)
  if (a.type === 'stamp') next.fontSize = a.fontSize * sy
  return next
}

/**
 * Stretching by a handle. The side opposite the handle stays exactly where it
 * is, whatever angle the object lies at: the movement is read in the object's
 * own directions, and its centre moves by half of it.
 */
export function stretch(r: Rect, deg: number, handle: Handle, by: Point, { ratio = 0, middle = false, min = 8, minHeight = min }: {
  /** Height for one of width, when that has to stay */
  ratio?: number
  /** Around the centre, both sides at once */
  middle?: boolean
  min?: number
  minHeight?: number
} = {}): Rect {
  const own = turn(by, { x: 0, y: 0 }, -deg)
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0
  const twice = middle ? 2 : 1
  let w = Math.max(min, r.width + own.x * sx * twice)
  let h = Math.max(minHeight, r.height + own.y * sy * twice)
  if (ratio) {
    // Whichever way the pointer went further decides
    if (sx && (!sy || w * ratio >= h)) h = w * ratio
    else w = h / ratio
  }
  const c = centre(r)
  const shift = middle ? { x: 0, y: 0 } : turn({ x: sx * (w - r.width) / 2, y: sy * (h - r.height) / 2 }, { x: 0, y: 0 }, deg)
  return { x: c.x + shift.x - w / 2, y: c.y + shift.y - h / 2, width: w, height: h }
}

/** A quarter of a turn of the page underneath: objects go along with the paper. */
export function turnedWithPage<A extends Annotation>(a: A, pageHeight: number): A {
  const p = (q: Point) => ({ x: pageHeight - q.y, y: q.x })
  const box = (r: Rect) => around(corners(r).map(p))
  const next: any = { ...a }
  delete next.flow
  if (a.type === 'draw') next.points = a.points.map(p)
  else if (a.type === 'sticky') { const at = p({ x: a.position.x, y: a.position.y + PIN }); next.position = at }
  else if (a.type === 'textbox' || a.type === 'stamp' || a.type === 'image' || a.type === 'signature') {
    // Stays the shape it is, and turns
    const c = p(centre(a.rect))
    next.rect = { ...a.rect, x: c.x - a.rect.width / 2, y: c.y - a.rect.height / 2 }
    next.rotation = (turnOf(a) + 90) % 360
    if (a.type === 'textbox' && a.cover) next.cover = { ...a.cover, rect: box(a.cover.rect) }
  } else {
    next.rect = box((a as any).rect)
    if (a.type === 'shape' && isLine(a)) next.points = ends(a).map(p)
    if ('quads' in a && a.quads) next.quads = a.quads.map(box)
  }
  return next
}

const near = (p: Point, a: Point, b: Point) => {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}
export const inside = (p: Point, r: Rect, slack = 0) =>
  p.x >= r.x - slack && p.x <= r.x + r.width + slack && p.y >= r.y - slack && p.y <= r.y + r.height + slack

/** Is the point on the object? */
export function hits(a: Annotation, p: Point, slack = 4): boolean {
  if (a.type === 'draw') return a.points.some((q, i) => near(p, q, a.points[i + 1] ?? q) <= slack + a.strokeWidth / 2)
  if (isLine(a)) { const [q, r] = ends(a as any); return near(p, q, r) <= slack + (a as any).strokeWidth / 2 }
  if ('quads' in a && a.quads) return a.quads.some(q => inside(p, q))
  const r = frame(a)
  return inside(turn(p, centre(r), -turnOf(a)), r)
}

/** What is left of a stroke after a round eraser went from `a` to `b`. Null: nothing was touched. */
export function erased(points: Point[], a: Point, b: Point, radius: number): Point[][] | null {
  if (points.length === 1) return near(points[0], a, b) <= radius ? [] : null
  // Long straight stretches have no points in them to remove
  const fine: Point[] = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i], n = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / Math.max(1, radius / 3))
    if (n > 1 && Math.min(near(p, a, b), near(q, a, b)) > radius && near(a, p, q) > radius && near(b, p, q) > radius) { fine.push(q); continue }
    for (let k = 1; k <= n; k++) fine.push({ x: p.x + (q.x - p.x) * k / n, y: p.y + (q.y - p.y) * k / n })
  }
  const keep: Point[][] = []
  let run: Point[] = [], touched = false
  for (const p of fine) {
    if (near(p, a, b) <= radius) { touched = true; if (run.length > 1) keep.push(run); run = [] } else run.push(p)
  }
  if (!touched) return null
  if (run.length > 1) keep.push(run)
  return keep.map(k => thin(k, 0.15))
}

/** Drops the points a line can do without. */
export function thin(points: Point[], slack: number): Point[] {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const todo: Array<[number, number]> = [[0, points.length - 1]]
  while (todo.length) {
    const [from, to] = todo.pop()!
    let far = 0, at = 0
    for (let i = from + 1; i < to; i++) { const d = near(points[i], points[from], points[to]); if (d > far) { far = d; at = i } }
    if (far > slack) { keep[at] = 1; todo.push([from, at], [at, to]) }
  }
  return points.filter((_, i) => keep[i])
}

/** A path as [command, ...points]: the same list draws on screen and into the file. */
export type Path = Array<['M' | 'L' | 'C' | 'Z', ...Point[]]>
export const svg = (path: Path) => path.map(([c, ...p]) => c + p.map(q => `${+q.x.toFixed(2)} ${+q.y.toFixed(2)}`).join(' ')).join('')

/** A curve through all the points of a pen stroke. */
export function strokePath(points: Point[]): Path {
  const p = points
  if (p.length === 1) return [['M', p[0]], ['L', { x: p[0].x + 0.01, y: p[0].y }]]
  const path: Path = [['M', p[0]]]
  if (p.length === 2) return [...path, ['L', p[1]]]
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, d] = [p[i - 1] ?? p[i], p[i], p[i + 1], p[i + 2] ?? p[i + 1]]
    path.push(['C', { x: b.x + (c.x - a.x) / 6, y: b.y + (c.y - a.y) / 6 }, { x: c.x - (d.x - b.x) / 6, y: c.y - (d.y - b.y) / 6 }, c])
  }
  return path
}
export const boxPath = (r: Rect): Path => { const [a, b, c, d] = corners(r); return [['M', a], ['L', b], ['L', c], ['L', d], ['Z']] }
export function ellipsePath(r: Rect): Path {
  const k = 0.5523, c = centre(r), rx = r.width / 2, ry = r.height / 2
  const at = (x: number, y: number) => ({ x: c.x + x * rx, y: c.y + y * ry })
  return [['M', at(1, 0)], ['C', at(1, k), at(k, 1), at(0, 1)], ['C', at(-k, 1), at(-1, k), at(-1, 0)],
    ['C', at(-1, -k), at(-k, -1), at(0, -1)], ['C', at(k, -1), at(1, -k), at(1, 0)], ['Z']]
}
/** An arrow in one piece: a see-through one must not be darker where its parts meet. */
export function arrowPath(from: Point, to: Point, width: number): Path {
  const len = Math.max(0.1, Math.hypot(to.x - from.x, to.y - from.y)), size = Math.min(len, 7 + width * 3)
  const cos = (to.x - from.x) / len, sin = (to.y - from.y) / len
  const at = (back: number, side: number): Point => ({ x: to.x - cos * back - sin * side, y: to.y - sin * back + cos * side })
  const half = width / 2, wing = Math.max(size * 0.42, half), neck = size * 0.86
  return [['M', at(len, half)], ['L', at(neck, half)], ['L', at(size, wing)], ['L', to], ['L', at(size, -wing)], ['L', at(neck, -half)], ['L', at(len, -half)], ['Z']]
}
/** The strips an underline or a strike-through is made of. */
export function strips(a: { type: string; rect: Rect; quads?: Rect[] }): Rect[] {
  const lines = a.quads ?? [a.rect]
  if (a.type === 'highlight') return lines
  return lines.map(q => {
    const t = Math.max(1, Math.min(3, q.height * 0.07))
    return { x: q.x, width: q.width, height: t, y: a.type === 'underline' ? q.y + q.height * (a.quads ? 0.9 : 1) - t : q.y + q.height * (a.quads ? 0.56 : 0.5) - t / 2 }
  })
}
