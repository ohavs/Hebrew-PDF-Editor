import type { Rect } from '../store/types'
import { readLine, wayOfPage, type ReadLine, type Way } from '../read/order'
import { groupIntoLines, pageRuns, type Run } from '../utils/textEdit'
import { drawnOn, facesOn, type Bar, type Drawn, type Ink } from './drawn'
import { bandsOf, boxGrid, inside, isWhite, looseGrids, ruledGrids, spread, type Grid, type GridCell } from './tables'
import { gaugeOf, habitsOf, parasOf, rowsIn, settleMarks, type Align, type Dot, type Gauge, type Habits, type Look, type Para, type Room } from './text'

export interface TableCell extends GridCell { blocks: Para[]; stand: 'top' | 'center' | 'bottom' }
export interface Table { kind: 'table'; way: Way; rect: Rect; /** Its first row is said again on every page; where it ends, on the last of them */ again?: boolean; tail?: number; xs: number[]; ys: number[]; cells: TableCell[] }
export interface Picture { kind: 'picture'; rect: Rect; align: Align; /** Text stands beside it: at one side of it, or at both */ beside?: 'one' | 'both'; /** How far from it the text ends */ clear?: number }
export type Block = Para | Table | Picture
/** What stands under one another: one column, or a few side by side. */
export interface Section { columns: Array<{ room: Room; blocks: Block[] }> }
export interface PageLayout { width: number; height: number; way: Way; room: Room; sections: Section[]; habits: Habits }

const right = (r: Rect) => r.x + r.width, bottom = (r: Rect) => r.y + r.height
const touch = (a: Rect, b: Rect, near = 0) => a.x < right(b) + near && b.x < right(a) + near && a.y < bottom(b) + near && b.y < bottom(a) + near
const unite = (a: Rect, b: Rect): Rect => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, width: Math.max(right(a), right(b)) - x, height: Math.max(bottom(a), bottom(b)) - y } }
const middle = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1]

/** What is needed of a page to know how it is built. A scan is made of the same. */
export interface Parts { width: number; height: number; runs: Run[]; looks: Look[]; drawn: Drawn }

/** The runs of a page, each with how it looks. */
export async function partsOf(pdfDoc: any, n: number, OPS: Record<string, number>, turn = 0): Promise<Parts> {
  const page = await pdfDoc.getPage(n + 1), rotation = ((page.rotate || 0) + turn) % 360, { width, height } = page.getViewport({ scale: 1, rotation })
  const { styles } = await page.getTextContent(), drawn = await drawnOn(page, OPS, rotation), faces = facesOn(page, styles), all = (await pageRuns(pdfDoc, n, turn)).runs
  const looks: Look[] = [], keys = new Map<string, number>()
  const under = new Set<Bar>()
  // What was covered is not written: a page is made again as it is seen
  const over = (list: Ink[], r: Run) => list.reduce((sum, k) => sum + (Math.abs(k.y - r.baseline) < 1.6 ? Math.max(0, Math.min(k.x1, r.x + r.width) - Math.max(k.x0, r.x)) : 0), 0)
  const runs = drawn.hidden.length ? all.filter(r => over(drawn.hidden, r) <= Math.max(over(drawn.inks, r), r.width * 0.5)) : all
  // A colour just around some words of a line marks them
  const marks = drawn.fills.flatMap(f => {
    if (isWhite(f.color)) return []
    const own = runs.filter(r => inside(r, f.rect, 0)), size = Math.max(...own.map(r => r.size ?? 10)), beside = (o: Rect) => o !== f.rect && Math.abs(o.y - f.rect.y) < 2 && Math.abs(o.height - f.rect.height) < 2 && touch(o, f.rect, 1.5)
    if (!own.length || f.rect.height > size * 1.9 || own.some(r => Math.abs(r.baseline - own[0].baseline) > 2)) return []
    if (f.rect.width - (Math.max(...own.map(right)) - Math.min(...own.map(r => r.x))) > size * 1.2 || drawn.fills.some(o => beside(o.rect)) || drawn.down.some(d => (Math.abs(d.x0 - f.rect.x) < 3 || Math.abs(d.x0 - right(f.rect)) < 3) && d.y0 < f.rect.y + 3 && d.y1 > bottom(f.rect) - 3)) return []
    return [{ ...f, own }]
  })
  for (const r of runs) {
    const f = faces[r.font ?? ''], size = Math.round((r.size ?? 10) * 2) / 2
    let color = '#000000', most = 0
    for (const k of drawn.inks) if (Math.abs(k.y - r.baseline) < 1.6) { const o = Math.min(k.x1, r.x + r.width) - Math.max(k.x0, r.x); if (o > most) { most = o; color = k.color } }
    let lined = 0
    for (const b of drawn.across) {
      const y = (b.y0 + b.y1) / 2 - r.baseline
      if (y < -0.5 || y > size * 0.32 || b.thick > size * 0.2) continue
      const o = Math.min(b.x1, r.x + r.width) - Math.max(b.x0, r.x)
      if (o <= 0 || drawn.down.some(d => Math.abs(d.y1 - b.y0) < 2 && d.x0 > b.x0 - 3 && d.x1 < b.x1 + 3)) continue
      // A line under a word ends where the words of its line do
      const same = runs.filter(q => Math.abs(q.baseline - r.baseline) < 2), from = Math.max(...same.filter(q => q.x <= b.x0 + 3).map(q => q.x + q.width), -1e9), to = Math.min(...same.filter(q => q.x + q.width >= b.x1 - 3).map(q => q.x), 1e9)
      if (from < b.x0 - 3 || to > b.x1 + 3) continue
      lined += o
      under.add(b)
    }
    const look: Look = { font: f?.name ?? '', serif: !!f?.serif, size, bold: !!f?.bold, italic: !!f?.italic, under: lined > r.width * 0.6, color, shade: marks.find(m => m.own.includes(r))?.color, natural: f?.natural ?? 1.2, drop: f?.drop ?? 0.22 }, key = JSON.stringify(look)
    if (!keys.has(key)) { keys.set(key, looks.length); looks.push(look) }
    r.look = keys.get(key)!
  }
  drawn.across = drawn.across.filter(b => !under.has(b))
  drawn.fills = drawn.fills.filter(f => !marks.some(m => m.rect === f.rect))
  page.cleanup?.()
  return { width, height, runs, looks, drawn }
}

const linesOf = (runs: Run[], way: Way, apart?: number): ReadLine[] => runs.length ? groupIntoLines(runs, apart).map(l => readLine(l, way)).filter(l => l.text.trim()) : []

/** The columns of cells begin or end together, and so tell how their text stands. */
function filled(grid: Grid, runs: Run[], way: Way, habits: Habits, looks: Look[], gauge: Gauge): Table {
  const holds = grid.cells.map(c => linesOf(runs.filter(r => inside(r, c.rect, 0.5)), way)), sides = new Map<number, Align>()
  const pads = grid.cells.map((c, i) => { const l = holds[i]; if (!l.length) return null; const a = Math.min(...l.map(o => o.rect.x)) - c.rect.x, b = right(c.rect) - Math.max(...l.map(o => right(o.rect))); return { left: a, right: b, one: l.length === 1 } })
  for (let col = 0; col < grid.xs.length - 1; col++) {
    const own = pads.filter((p, i) => p && grid.cells[i].col === col && grid.cells[i].cols === 1 && grid.cells[i].row > 0) as Array<{ left: number; right: number }>
    if (own.length < 2) continue
    const range = (n: number[]) => { const s = [...n].sort((a, b) => a - b), k = Math.floor(s.length * 0.15); return s[s.length - 1 - k] - s[k] }, l = range(own.map(p => p.left)), r = range(own.map(p => p.right)), m = range(own.map(p => (p.left - p.right) / 2))
    if (Math.max(l, r) < 1.5) continue
    sides.set(col, m < Math.min(l, r) - 0.4 ? 'center' : (l < r) === (way === 'ltr') ? 'start' : 'end')
  }
  // How far from the lines the text is, for all of the table
  const near = pads.flatMap(p => p ? [Math.max(0, Math.min(p.left, p.right))] : []), pad = Math.min(12, near.length ? middle(near) : 5)
  const cells = grid.cells.map((c, i): TableCell => {
    const room = { x0: c.rect.x + pad, x1: right(c.rect) - pad }, blocks = parasOf(holds[i], room, { ...habits, both: false }, looks, gauge), p = pads[i], side = c.cols === 1 ? sides.get(c.col) : undefined
    for (const b of blocks) {
      if (b.rows === 1 && !b.mark && b.tabs.length === 0 && p) {
        const l = b.rect.x - c.rect.x, r = right(c.rect) - right(b.rect), toCentre = Math.abs(l - r)
        b.align = side && c.row > 0 ? side : toCentre < 3 && Math.min(l, r) > pad + 2 ? 'center' : (l < r) === (b.way === 'ltr') ? 'start' : 'end'
        if (toCentre < 3 && side !== 'center' && Math.min(l, r) <= pad + 2) b.align = side ?? 'start'
        b.indent = b.lead = 0
      } else if (b.align === 'start' && b.indent < 1.5) b.indent = 0
    }
    // Which way a cell is written goes by the table, not by the number in it
    for (const b of blocks) if (b.way !== way && !/[A-Za-z]{2}/.test(b.bits.map(x => x.text).join(''))) { b.way = way; if (b.align === 'start' || b.align === 'end') b.align = b.align === 'start' ? 'end' : 'start' }
    let stand: TableCell['stand'] = 'top'
    if (blocks.length) { const a = blocks[0].rect.y - c.rect.y, z = bottom(c.rect) - bottom(blocks[blocks.length - 1].rect); if (a > 5 && Math.abs(a - z) < Math.max(3, (a + z) * 0.2)) stand = 'center'; else if (a > z * 2 + 6) stand = 'bottom' }
    return { ...c, blocks, stand }
  })
  return { kind: 'table', way, xs: grid.xs, ys: grid.ys, cells, rect: { x: grid.xs[0], y: grid.ys[0], width: grid.xs[grid.xs.length - 1] - grid.xs[0], height: grid.ys[grid.ys.length - 1] - grid.ys[0] } }
}

interface Item { rect: Rect; line?: ReadLine; block?: Table | Picture }

/** Where the page is written in columns, they are told by a gap that nothing crosses, with long lines on both sides. */
function sectionsOf(items: Item[], h: number, way: Way, depth = 0): Item[][][] {
  if (!items.length) return []
  let best: { x: number; from: number; to: number; count: number; gap: number } | null = null
  const x0 = Math.min(...items.map(i => i.rect.x)), x1 = Math.max(...items.map(i => right(i.rect)))
  const blocks = items.filter(i => i.block)
  for (let x = x0 + h * 5; depth < 3 && x < x1 - h * 5; x += 2) {
    const cross = items.filter(i => i.rect.x < x && right(i.rect) > x).map(i => i.rect).sort((a, b) => a.y - b.y)
    let from = -Infinity
    for (const c of [...cross, null]) {
      let to = c ? c.y + c.height * 0.3 : Infinity
      // A picture that begins beside the line over the columns, or goes on beside the one under them, is in no column
      for (const { rect } of blocks) { if (rect.y < from - h * 0.5 && bottom(rect) > from && bottom(rect) < to) from = bottom(rect) - h * 0.1; if (rect.y > from && rect.y < to && bottom(rect) > to + h * 0.5) to = rect.y + h * 0.1 }
      const here = items.filter(i => { const m = i.rect.y + i.rect.height / 2; return m > from && m < to && !(i.rect.x < x && right(i.rect) > x) }), l = here.filter(i => right(i.rect) <= x && (i.line || i.block)), r = here.filter(i => i.rect.x >= x && (i.line || i.block))
      if (c) from = Math.max(from, bottom(c) - c.height * 0.3)
      if (l.length < 3 || r.length < 3) continue
      const gap = Math.min(...r.map(i => i.rect.x)) - Math.max(...l.map(i => right(i.rect)))
      if (gap < h * 0.7 || middle(l.map(i => i.rect.width)) < h * 7 || middle(r.map(i => i.rect.width)) < h * 7) continue
      const count = Math.min(l.length, r.length)
      if (!best || count > best.count || (count === best.count && gap > best.gap + 1)) best = { x, from: Math.min(...here.map(i => i.rect.y)) - 0.1, to: Math.max(...here.map(i => bottom(i.rect))) + 0.1, count, gap }
    }
  }
  if (!best) return [[items]]
  const { x, from, to } = best, mid = (i: Item) => i.rect.y + i.rect.height / 2, l = items.filter(i => mid(i) >= from && mid(i) <= to && right(i.rect) <= x + 1), r = items.filter(i => mid(i) >= from && mid(i) <= to && i.rect.x >= x - 1), here = new Set([...l, ...r])
  const above = items.filter(i => !here.has(i) && mid(i) < (from + to) / 2), below = items.filter(i => !here.has(i) && mid(i) >= (from + to) / 2)
  // More than two, when one side is made of columns too
  const more = (side: Item[]) => { const s = sectionsOf(side, h, way, depth + 1); return s.length === 1 ? s[0] : [side] }, sides = [...more(l), ...more(r)]
  return [...sectionsOf(above, h, way, depth), way === 'rtl' ? sides.reverse() : sides, ...sectionsOf(below, h, way, depth)]
}

/** Lines whose spaces are wider than those of the font: in what is printed at once, or between one thing printed and the next. */
function widerIn(inks: Ink[]) {
  const rows: Ink[][] = []
  for (const k of [...inks].sort((a, b) => a.y - b.y)) { const l = rows[rows.length - 1]; if (l && Math.abs(l[0].y - k.y) < 1) l.push(k); else rows.push([k]) }
  return rows.flatMap(row => {
    const out: Array<{ y: number; x0: number; x1: number; spaces: number; more: number }> = []
    let last: Ink | undefined
    for (const k of row.sort((a, b) => a.x0 - b.x0)) {
      const l = out[out.length - 1], gap = last ? (k.x0 - last.x1) / k.size : 0
      if (l && last && gap < 1.2) { l.x1 = Math.max(l.x1, k.x1); l.spaces += k.spaces; l.more += k.more + (k.spaces || last.spaces ? Math.max(0, gap) : 0) } else out.push({ y: k.y, x0: k.x0, x1: k.x1, spaces: k.spaces, more: k.more })
      last = k
    }
    return out.filter(l => l.spaces > 2 && l.more > l.spaces * 0.015)
  })
}

/** A margin is a number of millimetres, or of eighths of an inch, a little smaller than what was measured. */
const roundMargin = (m: number) => { const near = [72 / 25.4, 9].map(step => Math.floor((m + 0.05) / step) * step).filter(s => s > m - 0.5); return near.length ? Math.max(...near) : m }

interface Known { runs: Run[]; drawn: Drawn; h: number; way: Way; grids: Grid[]; size: number }
const frame = (g: Grid): Rect => ({ x: g.xs[0], y: g.ys[0], width: g.xs[g.xs.length - 1] - g.xs[0], height: g.ys[g.ys.length - 1] - g.ys[0] })
/** Whether two colours are of one table: side by side and as high, or one over the other and as wide. */
const together = (a: Rect, b: Rect) => a !== b && touch(a, b, 2) && (Math.abs(a.y - b.y) < 2 && Math.abs(a.height - b.height) < 2 || Math.abs(a.x - b.x) < 2 && Math.abs(a.width - b.width) < 2)

/** Text on a colour of its own, which is not a row of a table, is a box: a table of one cell. */
function boxes({ runs, drawn, h, way, grids, size }: Known) {
  const fills = drawn.fills.filter(f => !isWhite(f.color) && f.rect.width * f.rect.height < size * 0.8 && f.rect.height > h * 0.9 && f.rect.width > h * 3)
  for (const { rect } of [...fills].sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height)) {
    const own = runs.filter(r => inside(r, rect, 0))
    if (!own.length || own.some(r => r.x < rect.x - 2 || right(r) > right(rect) + 2) || grids.some(g => touch(frame(g), rect, -1)) || drawn.art.some(a => (a.width > h || a.height > h) && touch(a, rect, -1))) continue
    if (fills.some(o => together(o.rect, rect)) || bandsOf(linesOf(own, way, 1)).some(b => b.lines.length > 1)) continue
    grids.push(boxGrid(rect, drawn))
  }
}

/** Colours that nothing is written on are drawings, and so are the lines that hold them together, as those of a chart do. */
function shapes({ runs, drawn, h, grids, size }: Known): Rect[] {
  const free = drawn.fills.filter(f => !isWhite(f.color) && f.rect.width * f.rect.height < size * 0.8 && !grids.some(g => touch(frame(g), f.rect, -1))), written = free.filter(f => runs.some(r => inside(r, f.rect, 0)))
  let all = free.filter(f => !written.includes(f) && !written.some(w => together(w.rect, f.rect) || touch(w.rect, f.rect, -1))).map(f => ({ rect: f.rect, of: 1 }))
  if (!all.length) return []
  const join = (own: typeof all, more?: Rect) => { const rest = all.filter(a => !own.includes(a)), rects = [...own.map(a => a.rect), ...more ? [more] : []]; all = [...rest, { rect: rects.reduce(unite), of: own.reduce((n, a) => n + a.of, 0) }] }
  // The columns of a chart stand on one line, or begin at one
  for (const side of [(r: Rect) => bottom(r), (r: Rect) => r.x, (r: Rect) => right(r)]) for (const a of [...all]) {
    const own = all.filter(o => Math.abs(side(o.rect) - side(a.rect)) < 1)
    if (own.length > 2) join(own)
  }
  for (const b of [...drawn.across, ...drawn.down]) {
    const rect = { x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 }, own = all.filter(a => touch(a.rect, rect, 1.5))
    if (own.length && !grids.some(g => touch(frame(g), rect)) && (own.length > 1 || Math.max(rect.width, rect.height) < Math.max(own[0].rect.width, own[0].rect.height) * 1.4)) join(own, rect)
  }
  // What is written around a chart says what its lines are
  return all.map(a => a.of < 3 ? a.rect : runs.filter(r => touch(a.rect, r, h * 0.9) && r.width < a.rect.width * 0.5).reduce((u: Rect, r) => unite(u, { x: r.x, y: r.y, width: r.width, height: r.height }), a.rect))
}

/** How a page is built, from what is printed on it. */
export function layoutOf({ width, height, runs, looks, drawn }: Parts, known?: { both?: boolean }): PageLayout {
  const gauge = gaugeOf(runs), way = wayOfPage(runs), h = runs.length ? middle(runs.map(r => r.height)) : 12, page = { x: 0, y: 0, width, height }
  // Small round things are dots of a list. A picture of the whole page is what the page was scanned as.
  const dots: Dot[] = drawn.art.filter(a => a.width < h * 0.7 && a.height < h * 0.7 && a.width > 1).map(rect => ({ rect }))
  const grids = ruledGrids(drawn, page).filter(g => { const box = { x: g.xs[0], y: g.ys[0], width: g.xs[g.xs.length - 1] - g.xs[0], height: g.ys[g.ys.length - 1] - g.ys[0] }; return runs.some(r => inside(r, box, 0)) })
  boxes({ runs, drawn, h, way, grids, size: width * height })
  const boxOf = (g: Grid): Rect => ({ x: g.xs[0], y: g.ys[0], width: g.xs[g.xs.length - 1] - g.xs[0], height: g.ys[g.ys.length - 1] - g.ys[0] })
  const free = runs.filter(r => !grids.some(g => inside(r, boxOf(g), 0)))
  let art: Rect[] = [...drawn.art.filter(a => (a.width >= h * 0.7 || a.height >= h * 0.7) && a.width * a.height < width * height * 0.8), ...shapes({ runs, drawn, h, way, grids, size: width * height })]
  for (let again = true; again;) { again = false; for (let i = 0; i < art.length && !again; i++) for (let j = i + 1; j < art.length; j++) if (touch(art[i], art[j], 3)) { art[i] = unite(art[i], art[j]); art.splice(j, 1); again = true; break } }
  art = art.filter(a => a.width > 6 && a.height > 6)
  const rows = rowsIn(linesOf(free, way), way), wide = rows.length ? { x0: Math.min(...rows.map(r => r.x0)), x1: Math.max(...rows.map(r => r.x1)) } : { x0: width * 0.12, x1: width * 0.88 }
  let habits = habitsOf(rows, wide, way)
  if (known?.both) habits.both = true
  const wider = widerIn(drawn.inks)
  habits.wider = wider
  const text = free.filter(r => !art.some(a => inside(r, a, 0))), lines = linesOf(text, way, 1), taken = new Set<Bar>()
  const items: Item[] = [...lines.map(line => ({ rect: line.rect, line })), ...grids.map(g => ({ rect: boxOf(g), block: filled(g, runs.filter(r => inside(r, boxOf(g), 0)), way, habits, looks, gauge) })), ...art.map(rect => ({ rect, block: { kind: 'picture' as const, rect, align: 'start' as Align } }))]
  const rules = drawn.across.filter(b => b.x1 - b.x0 > width * 0.15 && !grids.some(g => b.y0 > g.ys[0] - 3 && b.y1 < g.ys[g.ys.length - 1] + 3)).map(b => ({ rect: { x: b.x0, y: b.y0, width: b.x1 - b.x0, height: Math.max(0.1, b.y1 - b.y0) } }))
  // Long lines across keep what they cross from being columns, and are nothing by themselves
  const parts = sectionsOf([...items, ...rules], h, way).map(cols => cols.map(c => c.filter(i => i.line || i.block))).filter(cols => cols.some(c => c.length))
  const room: Room = items.length ? { x0: Math.min(...items.map(i => i.rect.x)), x1: Math.max(...items.map(i => right(i.rect))) } : { x0: width * 0.12, x1: width * 0.88 }
  // Text that is even at one side only does not tell where the other side is. Most pages have the same margin on both.
  const even = way === 'rtl' ? width - room.x1 : room.x0, less = way === 'rtl' ? room.x0 - even : width - even - room.x1
  if (!habits.both && less > 0 && less < width * 0.06) { room.seen = { x0: room.x0, x1: room.x1 }; if (way === 'rtl') room.x0 = even; else room.x1 = width - even }
  // Widths in a file are rounded, and a whole line of them is short by a little. A margin that is almost a round one is that one
  if (habits.both && items.length) { room.x0 = roundMargin(room.x0); room.x1 = width - roundMargin(width - room.x1) }
  const sections = parts.map((cols): Section => ({
    columns: cols.map(c => {
      const near = text.filter(r => c.some(i => i.line && inside(r, i.rect, 0.5)))
      const own: Room = cols.length > 1 && c.length ? { x0: Math.min(...c.map(i => i.rect.x)), x1: Math.max(...c.map(i => right(i.rect))) } : room, lines = linesOf(near, way)
      if (cols.length > 1) habits = { ...habitsOf(rowsIn(lines, way), own, way), wider }
      const loose = looseGrids(linesOf(near, way, 0.55), drawn, taken), tables = loose.map(g => { spread(g, g.lines); return filled(g, near.filter(r => g.lines.some(l => inside(r, l.rect, 0.5))), way, habits, looks, gauge) })
      const blocks: Array<Table | Picture> = [...tables, ...c.flatMap(i => i.block ? [i.block] : [])].sort((a, b) => a.rect.y - b.rect.y), out: Block[] = []
      // Where text stands beside a picture, the picture takes some of the room
      const cuts: NonNullable<Room['cuts']> = []
      for (const b of blocks) if (b.kind === 'picture') {
        const by = lines.filter(l => { const m = l.rect.y + l.rect.height / 2; return m > b.rect.y && m < bottom(b.rect) }), l = by.filter(o => right(o.rect) <= b.rect.x + 1), r = by.filter(o => o.rect.x >= right(b.rect) - 1)
        if (l.length + r.length < by.length || !by.length) continue
        b.beside = l.length && r.length ? 'both' : 'one'
        if (b.beside === 'one') b.clear = Math.max(0, r.length ? Math.min(...r.map(o => o.rect.x)) - right(b.rect) : b.rect.x - Math.max(...l.map(o => right(o.rect))))
        if (b.beside === 'one') {
          // Between the longest line and the word that did not go into one of them
          const side = by.sort((a, b) => a.rect.y - b.rect.y), long = Math.max(...side.map(o => o.rect.width)), more = Math.min(...side.slice(1).map((o, i) => { const p = o.pieces[0], size = p.size; return side[i].rect.width + (gauge(' ', p.look ?? 0) + gauge(o.text.trim().split(/\s/)[0], p.look ?? 0)) * size }))
          if (more < Infinity && more > long) b.clear = Math.max(2, b.clear! - Math.min((more - long) / 2, b.clear! * 0.7))
        }
        if (b.beside === 'one') cuts.push({ y0: b.rect.y - h * 0.3, y1: bottom(b.rect) + h * 0.6, x0: r.length ? Math.min(...r.map(o => o.rect.x)) : own.x0, x1: l.length ? Math.max(...l.map(o => right(o.rect))) : own.x1 })
      }
      if (cuts.length) own.cuts = [...own.cuts ?? [], ...cuts]
      let left = lines.filter(l => !loose.some(g => g.lines.some(o => inside(o.rect, l.rect, 0.5))))
      for (const b of blocks) {
        const over = left.filter(l => l.rect.y + l.rect.height / 2 < b.rect.y + (b.kind === 'picture' && !b.beside ? b.rect.height / 2 : 0))
        out.push(...parasOf(over, own, habits, looks, gauge, dots))
        if (b.kind === 'picture') { const s = b.rect.x - own.x0, e = own.x1 - right(b.rect); b.align = Math.abs(s - e) < 8 ? 'center' : (s < e) === (way === 'ltr') ? 'start' : 'end' }
        // What is beside it comes after the picture, which hangs on it
        out.push(b)
        left = left.filter(l => !over.includes(l))
      }
      out.push(...parasOf(left, own, habits, looks, gauge, dots))
      return { room: own, blocks: out }
    }),
  }))
  // The line ends before the word that did not go into it
  for (const s of sections) for (const c of s.columns) {
    const most = Math.min(...c.blocks.map(b => b.kind === 'para' ? b.most ?? Infinity : Infinity)), now = c.room.x1 - c.room.x0, seen = Math.max(...c.blocks.map(b => way === 'rtl' ? c.room.x1 - b.rect.x : right(b.rect) - c.room.x0))
    if (most < Infinity && most > seen - 1) c.room = { ...c.room, most }
    // Lines that are all as long tell where it ends by themselves
    if (habits.both && c.room.most && c.room.most < now + 0.6) c.room.most = undefined
    if (c.room.most && c.room.most < now + 0.6) { const w = Math.max(seen + 0.1, Math.min(now, (seen + c.room.most) / 2)); if (way === 'rtl') c.room.x0 = c.room.x1 - w; else c.room.x1 = c.room.x0 + w }
  }
  if (sections.length && sections.every(s => s.columns.length === 1)) { const all = sections.map(s => s.columns[0].room); room.x0 = Math.max(...all.map(r => r.x0)); room.x1 = Math.min(...all.map(r => r.x1)); room.most = Math.min(...all.map(r => r.most ?? Infinity)) }
  const all = sections.flatMap(s => s.columns.flatMap(c => c.blocks))
  // Lines across the page belong to the paragraph over them, or to the one under them
  const paras = all.flatMap(b => b.kind === 'para' ? [b] : []), low = (p: Para) => p.last + p.size * 0.22, high = (p: Para) => p.first - p.size * 0.8
  const drawnAt: number[] = []
  for (const b of drawn.across) {
    const y = (b.y0 + b.y1) / 2, wide = b.x1 - b.x0
    if (drawnAt.some(o => Math.abs(o - y) < 2) || taken.has(b) || wide < (room.x1 - room.x0) * 0.6 || grids.some(g => y > g.ys[0] - 3 && y < g.ys[g.ys.length - 1] + 3) || all.some(a => a.kind !== 'para' && y > a.rect.y - 3 && y < bottom(a.rect) + 3)) continue
    const here = paras.filter(p => p.rect.x < b.x1 && right(p.rect) > b.x0), over = here.filter(p => low(p) <= y + 1).sort((a, b) => low(b) - low(a))[0], under = here.filter(p => high(p) >= y - 1).sort((a, b) => high(a) - high(b))[0], edge = { thick: b.thick, color: b.color }
    const a = over ? y - low(over) : Infinity, z = under ? high(under) - y : Infinity
    if (Math.min(a, z) > 30) continue
    drawnAt.push(y)
    if (a <= z && !over!.under) over!.under = { edge, gap: Math.max(0, a) }
    else if (under && !under.over) under.over = { edge, gap: Math.max(0, z) }
  }
  settleMarks(paras)
  // White letters were printed on a colour. Where Word has none behind them they would not be seen
  const seen = (list: Para[]) => { for (const p of list) for (const b of [...p.bits, ...p.whole ?? []]) if (/^#[ef].[ef].[ef].$/.test(b.look.color) && !b.look.shade) b.look = { ...b.look, color: '#000000' } }
  seen(paras)
  for (const b of all) if (b.kind === 'table') for (const c of b.cells) if (!c.fill) seen(c.blocks)
  for (const b of all) if (b.kind === 'table') for (const c of b.cells) settleMarks(c.blocks)
  return { width, height, way, room, sections, habits }
}
