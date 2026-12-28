import { v4 as uuidv4 } from 'uuid'
import type { Annotation, Flow } from '../store/types'
import { parted } from './text'

/**
 * A page that was made here is made of pieces: a text box for each paragraph, the
 * lines of the tables, the pictures. When a paragraph grows by a line, what is under
 * it goes down, as in a document. Each piece knows its own place, and where it is now
 * is counted anew from what has grown, so that taking the words out again brings
 * everything back.
 */
type Piece = Annotation & { flow: Flow; rect: { x: number; y: number; width: number; height: number } }
const isPiece = (a: Annotation): a is Piece => !!a.flow && 'rect' in a
/** Kept free at the bottom of the page, and between one piece and the next where they have to close up */
const MARGIN = 14, LEAST = 2

type Now = Map<Piece, { y: number; height: number }>
const grown = (p: Piece) => p.type === 'textbox' && !p.gone ? p.rect.height - p.flow.height : 0
const piecesOf = (all: Annotation[], page: number) => all.filter((a): a is Piece => a.pageIndex === page && isPiece(a))
const column = (f: Flow) => `${f.part}/${f.column}`

/** The objects of a document with those of this page at their places. `full`: they do not all go in any more. */
export function flowed(all: Annotation[], page: number, height: number): { all: Annotation[]; full: boolean } {
  const pieces = piecesOf(all, page)
  if (!pieces.length) return { all, full: false }
  const { now } = pushed(pieces), { full } = closeUp(now, height)
  return { full, all: all.map(a => { const to = now.get(a as Piece), r = (a as Piece).rect; return !to || Math.abs(to.y - r.y) < 0.01 && Math.abs(to.height - r.height) < 0.01 ? a : { ...a, rect: { ...r, y: to.y, height: to.height } } as Annotation }) }
}

/** Where each piece is after what is over it has grown, on a page without an end, and how far down a height of the page has gone. */
function pushed(pieces: Piece[]) {
  // What each column of each part pushes, and from where
  const pushes = new Map<string, Array<{ from: number; by: number }>>(), inCell = new Map<number, Piece[]>(), rows = new Map<string, { from: number; by: number }>()
  const add = (key: string, from: number, by: number) => { const l = pushes.get(key); if (l) l.push({ from, by }); else pushes.set(key, [{ from, by }]) }
  for (const p of pieces) {
    const by = grown(p), { low, cell } = p.flow
    if (low === undefined || Math.abs(by) < 0.5) continue
    if (cell) { const l = inCell.get(cell.n); if (l) l.push(p); else inCell.set(cell.n, [p]) } else add(column(p.flow), low, by)
  }
  // A row of a table grows with the fullest of its cells
  for (const own of inCell.values()) {
    const { cell } = own[0].flow, by = own.reduce((n, p) => n + grown(p), 0) - cell!.free, key = `${column(own[0].flow)}/${cell!.end.toFixed(1)}`
    if (by > (rows.get(key)?.by ?? 0)) rows.set(key, { from: cell!.end, by })
  }
  for (const [key, { from, by }] of rows) add(key.slice(0, key.lastIndexOf('/')), from, by)
  // A part goes down as far as the longest column over it
  const parts = new Map<number, number>()
  for (const [key, list] of pushes) { const part = +key.split('/')[0]; parts.set(part, Math.max(parts.get(part) ?? 0, list.reduce((n, p) => n + p.by, 0))) }
  const over = (f: Flow, at: number | undefined) => {
    let by = 0
    if (at === undefined) return by
    for (const [part, n] of parts) if (part < f.part) by += n
    for (const p of pushes.get(column(f)) ?? []) if (p.from <= at) by += p.by
    if (f.cell) for (const p of inCell.get(f.cell.n) ?? []) if (p.flow.low! <= at) by += grown(p)
    return by
  }
  const now: Now = new Map()
  for (const p of pieces) {
    const { y, at, height: h } = p.flow, top = y + over(p.flow, at)
    // A line or a colour goes on for as long as what it belongs to
    now.set(p, { y: top, height: p.fixed && p.type === 'shape' ? Math.max(0.1, y + h + over(p.flow, y + h) - top) : p.rect.height })
  }
  return { now, over }
}

/**
 * The objects with the end of a full page on page `next`, an empty one. A column goes on
 * there from what has no place, with all that is under it: a paragraph from one of its
 * lines, a long table from one of its rows, and a short one whole. What stands at the foot of the page, such as its number, stays
 * there. Null: there is no place to part it.
 */
export function carriedOn(all: Annotation[], page: number, height: number, next: number): Annotation[] | null {
  const pieces = piecesOf(all, page), { now, over } = pushed(pieces), was = (p: Piece) => p.flow.y + p.flow.height
  const low = (list: Piece[]) => Math.max(0, ...list.map(was)), at = (p: Piece) => now.get(p)!.y, end = (p: Piece) => at(p) + now.get(p)!.height
  const foot = new Set(pieces.filter(p => p.flow.y > height * 0.88 && p.flow.height < height * 0.05 && !p.flow.cell && p.flow.y - low(pieces.filter(o => o !== p && was(o) <= p.flow.y + 1)) > p.flow.height * 0.8))
  const body = pieces.filter(p => !foot.has(p)), limit = Math.max(foot.size ? Math.min(...[...foot].map(p => p.flow.y)) - 8 : height - MARGIN, low(body))
  const columns = new Map<string, Piece[]>(), go = new Set<Piece>(), halves = new Map<Piece, [Piece, Piece]>()
  for (const p of body) { const l = columns.get(column(p.flow)); if (l) l.push(p); else columns.set(column(p.flow), [p]) }
  for (const list of columns.values()) {
    const together: Array<{ from: number; end: number; own: Piece[] }> = []
    for (const p of list.sort((a, b) => at(a) - at(b))) {
      const l = together[together.length - 1], shared = l ? Math.min(l.end, end(p)) - at(p) : 0
      if (l && shared > Math.min(l.end - l.from, end(p) - at(p)) * 0.3) { l.own.push(p); l.end = Math.max(l.end, end(p)) } else together.push({ from: at(p), end: end(p), own: [p] })
    }
    const first = together.findIndex(t => t.end > limit + 0.5)
    if (first < 0) continue
    for (const t of together.slice(first)) for (const p of t.own) go.add(p)
    const { own, from, end: last } = together[first], [p, more] = own, two = !more && p.type === 'textbox' && !p.gone && !p.flow.cell && parted(p, limit - at(p))
    if (two) halves.set(p, two as [Piece, Piece])
    if (last - from < height / 3) continue
    // The line under a row, as it was and where it is now
    const rows = own.flatMap(({ flow: f }) => f.cell ? [{ at: f.cell.end + 1.5, now: f.cell.end + 1.5 + over({ ...f, cell: undefined }, f.cell.end + 1.5) }] : [])
      .filter(r => r.now <= limit && own.every(p => p.fixed || p.flow.y > r.at - 2 || was(p) < r.at + 2))
    const row = rows.sort((a, b) => b.now - a.now)[0]
    if (row) for (const p of own) {
      const { flow: f, rect } = p, upper = { ...p, flow: { ...f, height: row.at - f.y }, rect: { ...rect, y: at(p), height: row.now - at(p) } }
      if (was(p) < row.at + 1.5) go.delete(p)
      // The line itself is there twice: under the one part, and over the other
      if (p.fixed && Math.abs(f.y + f.height / 2 - row.at) < 1.5 && f.height < 4) { go.add(p); halves.set(p, [p, p]) }
      else if (p.fixed && f.y < row.at - 1.5 && was(p) > row.at + 1.5) halves.set(p, [upper, { ...p, rect: { ...rect, height: end(p) - row.now } }])
    }
  }
  const part = Math.min(...[...go].map(p => p.flow.part))
  for (const p of body) if (p.flow.part > part) go.add(p)
  if (!go.size || go.size === body.length && !halves.size) return null
  const from = (p: Piece) => halves.has(p) ? end(p) - halves.get(p)![1].rect.height : at(p)
  const up = Math.min(...[...go].map(from)) - Math.max(MARGIN * 2.5, Math.min(...body.map(p => p.flow.y)))
  return all.flatMap((a): Annotation[] => {
    const p = a as Piece, f = p.flow
    if (foot.has(p)) return [{ ...a, flow: { ...f, at: undefined } }]
    if (!go.has(p)) return [a]
    // Its place there is its own from now on, with what it has grown so far
    const y = from(p) - up, height = end(p) - from(p), [stays, goes] = halves.get(p) ?? [null, p]
    const flow: Flow = { ...f, y, height, at: f.at === undefined ? undefined : y + f.at - f.y, low: f.low === undefined ? undefined : y + height - (was(p) - f.low) }
    if (f.cell) flow.cell = {
      n: f.cell.n, end: f.cell.end + over({ ...f, cell: undefined }, f.cell.end) - up,
      free: Math.max(0, f.cell.free - pieces.reduce((n, o) => o.flow.cell?.n === f.cell!.n ? n + grown(o) : n, 0)),
    }
    return [...stays ? [stays] : [], { ...goes, id: stays ? uuidv4() : p.id, pageIndex: next, rect: { ...goes.rect, y, height }, flow }]
  })
}

/** What went over the edge of the page takes the empty room between what is on it, from the first piece that moved down. */
function closeUp(now: Now, height: number): { full: boolean } {
  const all = [...now], end = Math.max(...all.map(([, r]) => r.y + r.height)), was = Math.max(...all.map(([p]) => p.flow.y + p.flow.height)), limit = Math.max(height - MARGIN, was), more = end - limit
  if (more < 0.5) return { full: false }
  const first = Math.min(...all.flatMap(([p, r]) => r.y > p.flow.y + 0.5 ? [r.y] : [])), gaps: Array<{ end: number; room: number }> = []
  let low = -Infinity
  // A frame around the page has everything in it, and is not in the way
  for (const [, r] of all.filter(([p, r]) => !(p.fixed && r.height > height * 0.5)).sort((a, b) => a[1].y - b[1].y)) {
    if (low > -Infinity && r.y >= first - 0.5 && r.y - low > LEAST) gaps.push({ end: r.y, room: r.y - low - LEAST })
    low = Math.max(low, r.y + r.height)
  }
  const room = gaps.reduce((n, g) => n + g.room, 0), part = room ? Math.min(1, more / room) : 0, up = (y: number) => gaps.reduce((n, g) => g.end <= y + 0.5 ? n + g.room * part : n, 0)
  for (const [, r] of all) { const low = r.y + r.height, y = r.y - up(r.y); r.height = Math.max(0.1, low - up(low) - y); r.y = y }
  return { full: more > room + 0.5 }
}

/** One that was put elsewhere by hand stays there. Where it was, it still has the room it took. */
export const putBy = (a: Annotation, was: Annotation): Annotation => {
  if (!a.flow || !isPiece(a) || !isPiece(was)) return a
  if (a.pageIndex !== was.pageIndex) { const { flow: _, ...rest } = a; return rest as Annotation }
  return Math.abs(a.rect.y - was.rect.y) < 0.01 ? a : { ...a, flow: { ...a.flow, y: a.rect.y, at: undefined } }
}
