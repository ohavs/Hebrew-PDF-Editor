import type { Annotation, Flow } from '../store/types'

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

/** The objects of a document with those of this page at their places. `full`: they do not all go in any more. */
export function flowed(all: Annotation[], page: number, height: number): { all: Annotation[]; full: boolean } {
  const pieces = all.filter((a): a is Piece => a.pageIndex === page && isPiece(a))
  if (!pieces.length) return { all, full: false }
  const grown = (p: Piece) => p.type === 'textbox' && !p.gone ? p.rect.height - p.flow.height : 0
  // What each column of each part pushes, and from where
  const pushes = new Map<string, Array<{ from: number; by: number }>>(), inCell = new Map<number, Piece[]>(), rows = new Map<string, { from: number; by: number }>()
  const column = (f: Flow) => `${f.part}/${f.column}`, add = (key: string, from: number, by: number) => { const l = pushes.get(key); if (l) l.push({ from, by }); else pushes.set(key, [{ from, by }]) }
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
  const now = new Map<Piece, { y: number; height: number }>()
  for (const p of pieces) {
    const { y, at, height: h } = p.flow, top = y + over(p.flow, at)
    // A line or a colour goes on for as long as what it belongs to
    now.set(p, { y: top, height: p.fixed && p.type === 'shape' ? Math.max(0.1, y + h + over(p.flow, y + h) - top) : p.rect.height })
  }
  const { full } = closeUp(now, height)
  return { full, all: all.map(a => { const to = now.get(a as Piece), r = (a as Piece).rect; return !to || Math.abs(to.y - r.y) < 0.01 && Math.abs(to.height - r.height) < 0.01 ? a : { ...a, rect: { ...r, y: to.y, height: to.height } } as Annotation }) }
}

/** What went over the edge of the page takes the empty room between what is on it, from the first piece that moved down. */
function closeUp(now: Map<Piece, { y: number; height: number }>, height: number): { full: boolean } {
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
