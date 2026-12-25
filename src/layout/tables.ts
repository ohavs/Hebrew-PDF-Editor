import type { Rect } from '../store/types'
import type { ReadLine } from '../read/order'
import type { Bar, Drawn, Fill } from './drawn'

export interface Edge { thick: number; color: string }
/** A cell by its place in the table, counted from the left and from the top. */
export interface GridCell { row: number; col: number; rows: number; cols: number; rect: Rect; fill?: string; top?: Edge; bottom?: Edge; left?: Edge; right?: Edge }
export interface Grid { xs: number[]; ys: number[]; cells: GridCell[] }

const mid = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })
export const inside = (r: Rect, box: Rect, slack = 1) => { const c = mid(r); return c.x > box.x - slack && c.x < box.x + box.width + slack && c.y > box.y - slack && c.y < box.y + box.height + slack }
/** The places near each other are one. */
const levels = (all: number[], near: number) => {
  const out: number[][] = []
  for (const n of [...all].sort((a, b) => a - b)) { const last = out[out.length - 1]; if (last && n - last[last.length - 1] <= near) last.push(n); else out.push([n]) }
  return out.map(l => l.reduce((a, b) => a + b, 0) / l.length)
}
const nearest = (list: number[], n: number) => list.reduce((best, v, i) => Math.abs(v - n) < Math.abs(list[best] - n) ? i : best, 0)

interface Side { at: number; from: number; to: number; edge: Edge }
const flat = (b: Bar): Side => ({ at: (b.y0 + b.y1) / 2, from: b.x0, to: b.x1, edge: { thick: b.thick, color: b.color } }), tall = (b: Bar): Side => ({ at: (b.x0 + b.x1) / 2, from: b.y0, to: b.y1, edge: { thick: b.thick, color: b.color } })
/** The line that runs along here, if one does for most of the way. */
const along = (sides: Side[], at: number, from: number, to: number): Edge | undefined => {
  let got = 0, best: Side | undefined, most = 0
  for (const s of sides) if (Math.abs(s.at - at) < 3) { const o = Math.min(to, s.to) - Math.max(from, s.from); if (o > 0) { got += o; if (o > most) { most = o; best = s } } }
  return best && got > (to - from) * 0.55 ? best.edge : undefined
}
/** White, or so near it that nobody sees */
export const isWhite = (color: string) => /^#f[c-f]f[c-f]f[c-f]$/.test(color)
/** How far inside something its sides are */
export const off = (a: Rect, r: Rect) => [a.x - r.x, r.x + r.width - a.x - a.width, a.y - r.y, r.y + r.height - a.y - a.height]
const fillOf = (fills: Fill[], r: Rect) => {
  let color: string | undefined
  for (const f of fills) { const w = Math.min(r.x + r.width, f.rect.x + f.rect.width) - Math.max(r.x, f.rect.x), h = Math.min(r.y + r.height, f.rect.y + f.rect.height) - Math.max(r.y, f.rect.y); if (w > r.width * 0.8 && h > r.height * 0.7 && off(f.rect, r).filter(d => d > 3.5).length < 2) color = f.color }
  return color && !isWhite(color) ? color : undefined
}

/** The cells between these lines: where no line passes between two, they are one. */
function cellsOf(xs: number[], ys: number[], across: Side[], down: Side[], fills: Fill[], open = false): GridCell[] {
  const C = xs.length - 1, R = ys.length - 1, own = Array.from({ length: R * C }, (_, i) => i), top = (i: number): number => own[i] === i ? i : (own[i] = top(own[i])), join = (a: number, b: number) => { const x = top(a), y = top(b); if (x !== y) own[Math.max(x, y)] = Math.min(x, y) }
  if (!open) for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (c + 1 < C && !along(down, xs[c + 1], ys[r], ys[r + 1])) join(r * C + c, r * C + c + 1)
    if (r + 1 < R && !along(across, ys[r + 1], xs[c], xs[c + 1])) join(r * C + c, (r + 1) * C + c)
  }
  // What was joined has to be a box
  for (let again = true; again;) {
    again = false
    const spans = new Map<number, [number, number, number, number]>()
    for (let i = 0; i < R * C; i++) { const t = top(i), r = Math.floor(i / C), c = i % C, s = spans.get(t); spans.set(t, s ? [Math.min(s[0], r), Math.min(s[1], c), Math.max(s[2], r), Math.max(s[3], c)] : [r, c, r, c]) }
    for (const [t, [r0, c0, r1, c1]] of spans) for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (top(r * C + c) !== top(t)) { join(r * C + c, t); again = true }
  }
  const out = new Map<number, GridCell>()
  for (let i = 0; i < R * C; i++) {
    const t = top(i), r = Math.floor(i / C), c = i % C, cell = out.get(t)
    if (!cell) out.set(t, { row: r, col: c, rows: 1, cols: 1, rect: { x: 0, y: 0, width: 0, height: 0 } })
    else { cell.rows = Math.max(cell.rows, r - cell.row + 1); cell.cols = Math.max(cell.cols, c - cell.col + 1) }
  }
  for (const c of out.values()) {
    const x0 = xs[c.col], x1 = xs[c.col + c.cols], y0 = ys[c.row], y1 = ys[c.row + c.rows]
    Object.assign(c, { rect: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, top: along(across, y0, x0, x1), bottom: along(across, y1, x0, x1), left: along(down, x0, y0, y1), right: along(down, x1, y0, y1) })
    c.fill = fillOf(fills, c.rect)
  }
  return [...out.values()]
}

/** Tables whose lines were drawn. */
export function ruledGrids({ across, down, fills }: Drawn, page: { width: number; height: number }): Grid[] {
  const h = across.map(flat), v = down.map(tall), all = [...h, ...v], own = all.map((_, i) => i), top = (i: number): number => own[i] === i ? i : (own[i] = top(own[i]))
  const join = (a: number, b: number) => { own[top(a)] = top(b) }, near = 3
  for (let i = 0; i < h.length; i++) for (let j = 0; j < v.length; j++) if (v[j].at >= h[i].from - near && v[j].at <= h[i].to + near && h[i].at >= v[j].from - near && h[i].at <= v[j].to + near) join(i, h.length + j)
  const line = (list: Side[], from: number) => { const order = list.map((_, i) => i).sort((a, b) => list[a].at - list[b].at); for (let a = 0; a < order.length; a++) for (let b = a + 1; b < order.length && list[order[b]].at - list[order[a]].at < 1.5; b++) if (list[order[a]].from <= list[order[b]].to + near && list[order[b]].from <= list[order[a]].to + near) join(from + order[a], from + order[b]) }
  line(h, 0)
  line(v, h.length)
  const groups = new Map<number, { h: Side[]; v: Side[] }>()
  all.forEach((s, i) => { const t = top(i), g = groups.get(t) ?? groups.set(t, { h: [], v: [] }).get(t)!; (i < h.length ? g.h : g.v).push(s) })
  const out: Grid[] = []
  for (const g of groups.values()) {
    if (!g.v.length || !g.h.length) continue
    const xs = levels([...g.v.map(s => s.at)], near), ys = levels([...g.h.map(s => s.at)], near), x0 = Math.min(...g.h.map(s => s.from)), x1 = Math.max(...g.h.map(s => s.to)), y0 = Math.min(...g.v.map(s => s.from)), y1 = Math.max(...g.v.map(s => s.to))
    // One line across and one down are the sides of a chart
    if (xs.length < 2 && ys.length < 2) continue
    if (x0 < xs[0] - 6) xs.unshift(x0)
    if (x1 > xs[xs.length - 1] + 6) xs.push(x1)
    if (y0 < ys[0] - 6) ys.unshift(y0)
    if (y1 > ys[ys.length - 1] + 6) ys.push(y1)
    if (xs.length < 2 || ys.length < 2 || xs[xs.length - 1] - xs[0] < 12 || ys[ys.length - 1] - ys[0] < 8) continue
    // A frame around the whole page is no table
    if (xs.length === 2 && ys.length === 2 && (xs[1] - xs[0]) * (ys[1] - ys[0]) > page.width * page.height * 0.6) continue
    // The columns of a chart do not begin and end where the lines behind them do
    const own = (n: number, list: number[]) => list.some(l => Math.abs(l - n) < near), astray = fills.filter(f => !isWhite(f.color) && inside(f.rect, { x: xs[0], y: ys[0], width: xs[xs.length - 1] - xs[0], height: ys[ys.length - 1] - ys[0] }, 0) && !((own(f.rect.x, xs) || own(f.rect.x + f.rect.width, xs)) && (own(f.rect.y, ys) || own(f.rect.y + f.rect.height, ys))))
    if (astray.length > 2 && astray.length > (xs.length - 1) * (ys.length - 1) * 0.5) continue
    out.push({ xs, ys, cells: cellsOf(xs, ys, g.h, g.v, fills) })
  }
  return out
}

/** One box around some text, with its colour and the lines at its sides. */
export function boxGrid(r: Rect, { across, down, fills }: Drawn): Grid {
  const xs = [r.x, r.x + r.width], ys = [r.y, r.y + r.height]
  return { xs, ys, cells: cellsOf(xs, ys, across.map(flat), down.map(tall), fills) }
}

interface Span { from: number; to: number }
/** What stands under what: the columns that these make, apart by at least this much. */
export function unite(a: Span[], b: Span[], least: number): Span[] {
  const out: Span[] = []
  for (const s of [...a, ...b].sort((x, y) => x.from - y.from)) { const last = out[out.length - 1]; if (last && s.from - last.to < least) last.to = Math.max(last.to, s.to); else out.push({ ...s }) }
  return out
}
export interface Band { lines: ReadLine[]; top: number; bottom: number; /** Where its letters stand */ base: number }
/** The lines that stand side by side. */
export function bandsOf(lines: ReadLine[]): Band[] {
  const out: Band[] = []
  for (const l of [...lines].sort((a, b) => a.rect.y + a.rect.height / 2 - b.rect.y - b.rect.height / 2)) {
    const last = out[out.length - 1], base = l.rect.y + l.rect.height * 0.8, slack = l.rect.height * 0.25
    if (last && Math.abs(base - last.base) < slack && !last.lines.some(o => Math.min(o.rect.x + o.rect.width, l.rect.x + l.rect.width) - Math.max(o.rect.x, l.rect.x) > 2)) { last.lines.push(l); last.top = Math.min(last.top, l.rect.y); last.bottom = Math.max(last.bottom, l.rect.y + l.rect.height) }
    else out.push({ lines: [l], top: l.rect.y, bottom: l.rect.y + l.rect.height, base })
  }
  return out
}
const spans = (b: Band): Span[] => b.lines.map(l => ({ from: l.rect.x, to: l.rect.x + l.rect.width }))
const middle = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1]

/** Tables that only their columns tell of, or lines between their rows. */
export function looseGrids(lines: ReadLine[], { across, fills }: Drawn, taken: Set<Bar>): Array<Grid & { lines: ReadLine[] }> {
  const bands = bandsOf(lines), rules = across.filter(b => !taken.has(b) && b.x1 - b.x0 > 8), out: Array<Grid & { lines: ReadLine[] }> = []
  const ruled = (a: Band, b: Band, from: number, to: number) => rules.some(r => { const y = (r.y0 + r.y1) / 2; return y > a.base - 1 && y < b.base - (b.bottom - b.top) * 0.4 && r.x1 > from && r.x0 < to })
  for (let i = 0; i < bands.length; i++) {
    if (bands[i].lines.length < 2) continue
    const h = middle(bands[i].lines.map(l => l.rect.height)), least = h * 0.35
    let cols = unite(spans(bands[i]), [], least), j = i
    for (let k = i + 1; k < bands.length; k++) {
      const b = bands[k], a = bands[k - 1], own = unite(spans(b), [], least), more = unite(cols, own, least), rule = ruled(a, b, cols[0].from, cols[cols.length - 1].to)
      if (b.base - a.base > h * (rule ? 4 : 2.3)) break
      // A name that stands at the other side of its column than what is under it is met by the first of these that is wide
      const met = (s: Span, r: Band) => spans(r).some(o => o.from < s.to && o.to > s.from), name = (s: Span) => met(s, bands[i]) && !bands.slice(i + 1, k).some(r => met(s, r))
      const one = more.length === cols.length - 1 && more.length >= own.length && more.every(m => { const of = cols.filter(c => c.from < m.to && c.to > m.from); return of.length < 2 || of.length === 2 && of.filter(name).length === 1 && !of.every(c => met(c, bands[i])) })
      if (more.length < cols.length && !one || more.length < own.length || (own.length < 2 && more.length > cols.length)) break
      cols = more
      if (own.length > 1) j = k
    }
    const rows = bands.slice(i, j + 1), x0 = cols[0].from, x1 = cols[cols.length - 1].to, between = rows.slice(1).filter((b, n) => ruled(rows[n], b, x0, x1)).length
    const text = cols.length < 4 && !between && cols.every(c => middle(rows.flatMap(r => r.lines).filter(l => l.rect.x < c.to && l.rect.x + l.rect.width > c.from).map(l => l.rect.width)) > h * 9)
    const full = rows.filter(r => r.lines.length > 1).length
    if (text || full < 2 || cols.length < 2 || (cols.length === 2 && full < 3 && !between) || (!between && full < rows.length * 0.5)) continue
    // The marks of a list and the text after them are no table
    const mark = (s: Span) => { const l = rows.flatMap(r => r.lines).filter(l => l.rect.x < s.to && l.rect.x + l.rect.width > s.from); return l.length > 0 && l.every(l => /^\s*([•●▪■◦○‣·➢✓❖□–-]|\(?(\d{1,3}|[א-ת]{1,2}|[a-zA-Z])[.)])\s*$/.test(l.text)) }
    if (!between && (mark(cols[0]) || mark(cols[cols.length - 1]))) continue
    const from = rows[0].top, to = rows[rows.length - 1].bottom, near = rules.filter(r => r.y1 > from - h * 0.9 && r.y0 < to + h * 0.9 && r.x1 > x0 && r.x0 < x1), sides = near.map(flat)
    // Where the lines between the rows are cut, there the columns are
    const ends = near.flatMap(r => [r.x0, r.x1])
    // So they are where the colours behind its cells meet. Where nothing is drawn, text does not begin at the very edge of its cell
    const behind = fills.filter(f => f.rect.height > h * 0.8 && f.rect.y > from - h * 1.5 && f.rect.y + f.rect.height < to + h * 1.5 && f.rect.x + f.rect.width > x0 && f.rect.x < x1), meet = behind.flatMap(f => [f.rect.x, f.rect.x + f.rect.width]), room = h * 0.35
    const held = meet.length && Math.min(...meet) < x0 + 1 && Math.max(...meet) > x1 - 1 ? meet : [], free = !ends.length && !held.length, xs = [Math.min(free ? x0 - room : x0, ...ends, ...held)]
    // A name of a column that stands at one side of it and what is under it at the other are one column
    for (let c = 1; c < cols.length && cols.length > 2; c++) {
      const of = (s: Span) => new Set(rows.flatMap((r, n) => r.lines.some(l => l.rect.x < s.to && l.rect.x + l.rect.width > s.from) ? [n] : [])), a = of(cols[c - 1]), b = of(cols[c])
      if (![...a].some(n => b.has(n)) && (a.size === 1 && a.has(0) || b.size === 1 && b.has(0))) { cols[c - 1] = { from: cols[c - 1].from, to: cols[c].to }; cols.splice(c--, 1) }
    }
    const cuts = levels(ends.filter(e => e > x0 + 3 && e < x1 - 3), 2), told = cuts.filter(c => ends.filter(e => Math.abs(e - c) < 2).length >= between && !rows.some(r => r.lines.some(l => l.rect.x < c - 2 && l.rect.x + l.rect.width > c + 2)))
    if (between > 1 && told.length && told.length === cuts.length) xs.push(...told)
    else for (let c = 1; c < cols.length; c++) { const a = cols[c - 1].to, b = cols[c].from, cut = [ends, meet].map(l => l.filter(e => e > a - 1 && e < b + 1)).find(l => l.length) ?? []; xs.push(cut.length ? middle(cut) : (a + b) / 2) }
    xs.push(Math.max(free ? x1 + room : x1, ...ends, ...held))
    const ys: number[] = [], lines = rows.flatMap(r => r.lines), wide = fills.filter(f => f.rect.x < x0 + 4 && f.rect.x + f.rect.width > x1 - 4 && f.rect.y > from - h * 1.5 && f.rect.y + f.rect.height < to + h * 1.5)
    const first = [...near.map(r => (r.y0 + r.y1) / 2), ...wide.map(f => f.rect.y)].filter(y => y < rows[0].base - h * 0.5), last = [...near.map(r => (r.y0 + r.y1) / 2), ...wide.map(f => f.rect.y + f.rect.height)].filter(y => y > rows[rows.length - 1].base)
    ys.push(first.length ? Math.max(...first) : from)
    const steps = rows.slice(1).map((r, n) => r.base - rows[n].base), usual = Math.max(...steps)
    rows.slice(1).forEach((r, n) => {
      const a = rows[n], y = near.map(b => (b.y0 + b.y1) / 2).filter(y => y > a.base - 1 && y < r.base - h * 0.4), cut = wide.flatMap(f => [f.rect.y, f.rect.y + f.rect.height]).filter(y => y > a.base && y < r.base - h * 0.3)
      if (y.length) ys.push(middle(y))
      else if (cut.length) ys.push(cut[0])
      // Without a line between them a row that has less in it goes on with the one before
      else if (between < rows.length / 2 && !(r.lines.length < a.lines.length && steps[n] < usual * 0.85)) ys.push((a.bottom + r.top) / 2)
    })
    ys.push(last.length ? Math.min(...last) : to)
    out.push({ xs, ys, cells: cellsOf(xs, ys, sides, [], fills, true), lines })
    i = j
  }
  return out
}

/** A cell that holds nothing next to one that is too narrow for what it holds: the text goes over both. */
export function spread(grid: Grid, lines: ReadLine[]) {
  for (const l of lines) {
    const row = grid.ys.findIndex((y, i) => i + 1 < grid.ys.length && l.rect.y + l.rect.height / 2 >= y && l.rect.y + l.rect.height / 2 < grid.ys[i + 1])
    if (row < 0) continue
    const a = grid.cells.find(c => c.row === row && l.rect.x >= c.rect.x - 1.5 && l.rect.x < c.rect.x + c.rect.width - 1.5), b = grid.cells.find(c => c.row === row && l.rect.x + l.rect.width > c.rect.x + 1.5 && l.rect.x + l.rect.width <= c.rect.x + c.rect.width + 1.5)
    if (!a || !b || a === b || a.rows > 1 || b.rows > 1) continue
    a.cols = b.col + b.cols - a.col
    a.rect.width = b.rect.x + b.rect.width - a.rect.x
    a.right = b.right
    grid.cells = grid.cells.filter(c => c === a || c.row !== row || c.col < a.col || c.col >= a.col + a.cols)
  }
}
export { nearest }
