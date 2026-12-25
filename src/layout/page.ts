import type { Rect } from '../store/types'
import { readLine, wayOfPage, type ReadLine, type Way } from '../read/order'
import { groupIntoLines, pageRuns, type Run } from '../utils/textEdit'
import { drawnOn, facesOn, type Bar, type Drawn, type Ink, type Face, type Letters } from './drawn'
import { seenOn, type CanvasOf } from './scanned'
import { lying, type Said } from './turned'
import { widthsOf } from './widths'
import { off, bandsOf, boxGrid, inside, isWhite, looseGrids, ruledGrids, spread, type Grid, type GridCell } from './tables'
import { gaugeOf, habitsOf, parasOf, rowsIn, settleMarks, type Align, type Dot, type Gauge, type Habits, type Look, type Para, type Room } from './text'

export interface TableCell extends GridCell { blocks: Para[]; pictures?: Picture[]; /** What is written in it on its side */ turned?: Said; stand: 'top' | 'center' | 'bottom' }
export interface Table { kind: 'table'; way: Way; rect: Rect; /** Its first row is said again on every page; where it ends, on the last of them */ again?: boolean; tail?: number; /** Something stands beside it, and it stands at its place on the page */ beside?: boolean; shift?: number; xs: number[]; ys: number[]; cells: TableCell[] }
export interface Picture { kind: 'picture'; rect: Rect; align: Align; /** Text stands beside it: at one side of it, or at both */ beside?: 'one' | 'both' | 'block' | 'back' | 'page'; /** How far from it the text ends */ clear?: number; /** How far it was moved from where it is on the page */ shift?: number; /** The page it is on, where it is inside a table */ page?: number; /** No picture, but text on its side */ said?: Said; /** Of all that is there, only what these operations of the page draw */ only?: number[] }
export type Block = Para | Table | Picture
/** What stands under one another: one column, or a few side by side. */
export interface Section { /** One picture of the whole page, and no text to tell where text stands */ bare?: boolean; columns: Array<{ room: Room; blocks: Block[]; /** Something stands beside it, and it has only this room */ beside?: boolean }> }
export interface PageLayout { /** It was scanned, and lies so far from level: in degrees */ lean?: number; width: number; height: number; way: Way; room: Room; sections: Section[]; habits: Habits; /** How far it was turned to be read */ turn?: number; /** Pictures that text is written on: they stand behind it, without it */ backs: Picture[]; /** From where to where the notes at its end were */ notes?: { top: number; low: number } }

const right = (r: Rect) => r.x + r.width, bottom = (r: Rect) => r.y + r.height
const touch = (a: Rect, b: Rect, near = 0) => a.x < right(b) + near && b.x < right(a) + near && a.y < bottom(b) + near && b.y < bottom(a) + near
const unite = (a: Rect, b: Rect): Rect => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, width: Math.max(right(a), right(b)) - x, height: Math.max(bottom(a), bottom(b)) - y } }
const middle = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1]

/** What is needed of a page to know how it is built. A scan is made of the same. */
export interface Parts { /** It was scanned, and lies so far from level: in degrees */ lean?: number; width: number; height: number; runs: Run[]; looks: Look[]; drawn: Drawn; /** By the names of the fonts */ letters?: Map<string, Letters>; /** How far the page was turned to be read, and how far its text was moved */ turn?: number; moved?: number; /** Nothing on it can be read: it is what it looks like */ bare?: boolean; /** The page as those see it who read what is on its side */ sides?: { up?: Parts; down?: Parts } }

export function addLetters(all: Map<string, Letters>, font: string, own: Letters) {
  const to = all.get(font) ?? all.set(font, new Map()).get(font)!
  for (const [c, l] of own) { const o = to.get(c); if (o) o.n += l.n; else to.set(c, { ...l }) }
}

/** What was filled into the fields of a form, and written over a page: it is not a part of the page's own text. */
async function filledIn(page: any, rotation: number): Promise<Map<Run, Face>> {
  const out = new Map<Run, Face>(), notes: any[] = await page.getAnnotations().catch(() => [])
  if (!notes.length) return out
  const view = page.getViewport({ scale: 1, rotation })
  for (const a of notes) {
    if (a.hidden || a.noView || !a.rect || a.annotationFlags & 2) continue
    const [ax, ay, bx, by] = view.convertToViewportRectangle(a.rect), box = { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) }, say = a.defaultAppearanceData ?? {}
    const face = (name: string): Face => ({ name, bold: /bold|HeBo|TiBo/i.test(say.fontName ?? ''), italic: false, serif: /^Ti/.test(say.fontName ?? ''), natural: 1.15, drop: 0.21 })
    const add = (str: string, size: number, baseline: number, x: number | null, name = 'Arial') => {
      if (!str.trim()) return
      const sizes = widthsOf('Arial', false)!, width = name === 'Arial' ? [...str].reduce((n, c) => n + (sizes.get(c) ?? 560), 0) * size / 1000 : size * 0.9, hebrew = /[\u0590-\u05ff]/.test(str), side = a.textAlignment || (hebrew ? 2 : 0)
      out.set({ str, x: x ?? (side === 1 ? box.x + (box.width - width) / 2 : side === 2 ? box.x + box.width - width - 2 : box.x + 2), y: baseline - size * 0.9, width: Math.min(width, Math.max(box.width, size)), height: size * 1.15, baseline, size }, face(name))
    }
    if (a.subtype === 'Widget' && a.fieldType === 'Btn') {
      if (a.pushButton || !a.checkBox && !a.radioButton) continue
      const on = a.checkBox ? !!a.fieldValue && a.fieldValue !== 'Off' && (!a.exportValue || a.fieldValue === a.exportValue) : a.fieldValue != null && a.fieldValue === a.buttonValue, size = Math.min(14, Math.max(7, Math.min(box.width, box.height)))
      add(a.checkBox ? on ? '☒' : '☐' : on ? '●' : '○', size, box.y + box.height / 2 + size * 0.36, box.x, 'Segoe UI Symbol')
      continue
    }
    const value = a.subtype === 'FreeText' ? (a.textContent ?? []).join('\n') || a.contentsObj?.str : a.subtype === 'Widget' ? Array.isArray(a.fieldValue) ? a.fieldValue.join(', ') : a.fieldValue : null
    if (typeof value !== 'string' || !value.trim() || a.password) continue
    const lines = value.split(/\r\n?|\n/), many = lines.length > 1 || a.multiLine || a.subtype === 'FreeText', size = say.fontSize || Math.min(12, Math.max(6, many ? 11 : box.height * 0.65))
    lines.forEach((l, i) => add(l, size, many ? box.y + 2 + size * (0.95 + i * 1.16) : box.y + box.height / 2 + size * 0.35, null))
  }
  return out
}

/** Words that were printed again, almost where they were, to look bold: once is enough. */
function once(all: Run[]): { runs: Run[]; thick: Set<Run> } {
  const seen = new Map<string, Run[]>(), thick = new Set<Run>()
  const runs = all.filter(r => {
    const key = `${r.str}/${Math.round(r.size ?? 10)}`, near = (r.size ?? 10) * 0.12, same = seen.get(key), first = same?.find(o => Math.abs(o.x - r.x) < near && Math.abs(o.baseline - r.baseline) < near)
    if (!first) { if (same) same.push(r); else seen.set(key, [r]); return true }
    if (Math.abs(first.x - r.x) + Math.abs(first.baseline - r.baseline) > 0.04) thick.add(first)
    return false
  })
  return { runs, thick }
}

/** Small letters over the end of a word, or under it, are a part of its line. */
function raised(runs: Run[], looks: Look[], keys: Map<string, number>) {
  const sizeOf = (r: Run) => r.size ?? 10, big = runs.filter(r => r.str.trim()).sort((a, b) => a.baseline - b.baseline), first = (y: number) => { let a = 0, z = big.length; while (a < z) { const m = (a + z) >> 1; if (big[m].baseline < y) a = m + 1; else z = m } return a }
  const base = new Map(runs.map(r => [r, r.baseline])), told = new Map<Run, { to: Run; up: boolean }>()
  // Twice, for those that stand beside another small one
  for (let turn = 0; turn < 3; turn++) for (const r of runs) {
    if (told.has(r) || r.width > sizeOf(r) * 9) continue
    const s = sizeOf(r), y = base.get(r)!
    for (let i = first(y - s * 1.4); i < big.length && base.get(big[i])! < y + s * 1.4; i++) {
      const o = big[i], known = told.get(o), m = known?.to ?? o, S = sizeOf(m), up = base.get(m)! - y
      if (o === r || m === r || s > S * 0.88 || s < S * 0.4 || !known && (o.width < s * 0.3)) continue
      const gap = Math.max(r.x - right(o), o.x - right(r))
      if (gap > S * 0.45 || gap < -S * 0.35 || (up < 0 ? up < -S * 0.4 || up > -S * 0.06 : up < S * 0.18 || up > S * 0.75)) continue
      told.set(r, { to: m, up: up > 0 })
      break
    }
  }
  for (const [r, { to, up }] of told) {
    const look: Look = { ...looks[r.look!], size: looks[to.look!].size, rise: up ? 'up' : 'down' }, key = JSON.stringify(look)
    if (!keys.has(key)) { keys.set(key, looks.length); looks.push(look) }
    r.look = keys.get(key)!; r.baseline = to.baseline; r.y = to.y; r.height = to.height
  }
}

/** The runs of a page, each with how it looks. */
export async function partsOf(pdfDoc: any, n: number, OPS: Record<string, number>, turn = 0, side = false, canvasOf?: CanvasOf): Promise<Parts> {
  const page = await pdfDoc.getPage(n + 1), rotation = ((page.rotate || 0) + turn) % 360, { width, height } = page.getViewport({ scale: 1, rotation })
  const { styles } = await page.getTextContent()
  // The typefaces are known only after the page was gone over
  let drawn = await drawnOn(page, OPS, rotation), all = (await pageRuns(pdfDoc, n, turn)).runs
  const faces = facesOn(page, styles), lies = side ? null : lying(drawn)
  if (lies) { const by = lies === 'up' ? 90 : 270; return { ...await partsOf(pdfDoc, n, OPS, turn + by, true, canvasOf), turn: turn + by } }
  // Words that were read from a scan stand for the picture they are written on. On any other page the picture says them
  const long = (list: Ink[]) => list.reduce((n, k) => n + k.x1 - k.x0, 0)
  const scan = drawn.unseen.length > 0 && long(drawn.unseen) > long(drawn.inks), seen = scan && canvasOf ? await seenOn(page, rotation, all, drawn.unseen, canvasOf) : null
  if (seen) { all = seen.runs; drawn = seen.drawn } else if (scan) drawn.art = drawn.art.filter(a => a.width * a.height < width * height * 0.3 && !drawn.unseen.some(k => touch({ x: k.x0, y: k.y - k.size * 0.7, width: k.x1 - k.x0, height: k.size * 0.7 }, a, -1)))
  else drawn.hidden.push(...drawn.unseen)
  const looks: Look[] = [], keys = new Map<string, number>(), typed = side ? new Map<Run, Face>() : await filledIn(page, rotation)
  all.push(...typed.keys())
  // A soft hyphen that is printed is a hyphen
  for (const r of all) if (r.str.includes('\u00ad')) r.str = r.str.replace(/\u00ad/g, '-')
  const under = new Set<Bar>()
  // What was covered is not written: a page is made again as it is seen
  const over = (list: Ink[], r: Run) => list.reduce((sum, k) => sum + (Math.abs(k.y - r.baseline) < 1.6 ? Math.max(0, Math.min(k.x1, r.x + r.width) - Math.max(k.x0, r.x)) : 0), 0)
  const { runs, thick } = once(drawn.hidden.length ? all.filter(r => over(drawn.hidden, r) <= Math.max(over(drawn.inks, r), r.width * 0.5)) : all)
  // A colour just around some words of a line marks them
  const marks = drawn.fills.flatMap(f => {
    if (isWhite(f.color)) return []
    const own = runs.filter(r => inside(r, f.rect, 0)), size = Math.max(...own.map(r => r.size ?? 10)), beside = (o: Rect) => o !== f.rect && Math.abs(o.y - f.rect.y) < 2 && Math.abs(o.height - f.rect.height) < 2 && touch(o, f.rect, 1.5)
    if (!own.length || f.rect.height > size * 1.9 || own.some(r => Math.abs(r.baseline - own[0].baseline) > 2)) return []
    if (f.rect.width - (Math.max(...own.map(right)) - Math.min(...own.map(r => r.x))) > size * 1.2 || drawn.fills.some(o => beside(o.rect)) || drawn.down.some(d => (Math.abs(d.x0 - f.rect.x) < 3 || Math.abs(d.x0 - right(f.rect)) < 3) && d.y0 < f.rect.y + 3 && d.y1 > bottom(f.rect) - 3)) return []
    return [{ ...f, own }]
  })
  for (const r of runs) {
    const f = seen?.faces.get(r) ?? faces[r.font ?? ''] ?? typed.get(r), size = Math.round((r.size ?? 10) * 2) / 2
    let color = '#000000', most = 0
    for (const k of drawn.inks) if (Math.abs(k.y - r.baseline) < 1.6) { const o = Math.min(k.x1, r.x + r.width) - Math.max(k.x0, r.x); if (o > most) { most = o; color = k.color } }
    let lined = 0, struck = 0
    for (const b of drawn.across) {
      const y = (b.y0 + b.y1) / 2 - r.baseline
      if (y < -size * 0.15 && y > -size * 0.45 && b.thick < size * 0.16 && b.x0 > r.x - size && b.x1 - b.x0 > size * 0.3) { const o = Math.min(b.x1, r.x + r.width) - Math.max(b.x0, r.x); if (o > 0) { struck += o; if (o > r.width * 0.6) under.add(b) } }
      if (y < -0.5 || y > size * 0.32 || b.thick > size * 0.2) continue
      const o = Math.min(b.x1, r.x + r.width) - Math.max(b.x0, r.x)
      if (o <= 0 || drawn.down.some(d => Math.abs(d.y1 - b.y0) < 2 && d.x0 > b.x0 - 3 && d.x1 < b.x1 + 3)) continue
      // A line under a word ends where the words of its line do
      const same = runs.filter(q => Math.abs(q.baseline - r.baseline) < 2), from = Math.max(...same.filter(q => q.x <= b.x0 + 3).map(q => q.x + q.width), -1e9), to = Math.min(...same.filter(q => q.x + q.width >= b.x1 - 3).map(q => q.x), 1e9)
      if (from < b.x0 - 3 || to > b.x1 + 3) continue
      const under_ = same.reduce((n, q) => n + Math.max(0, Math.min(b.x1, q.x + q.width) - Math.max(b.x0, q.x)), 0), gaps = same.filter(q => q.x < b.x1 && q.x + q.width > b.x0).length
      if (b.x1 - b.x0 - under_ > size * (1.5 + gaps * 0.4) && b.x1 - b.x0 < width * 0.5) continue
      lined += o
      under.add(b)
    }
    const look: Look = { font: f?.name ?? '', serif: !!f?.serif, size, bold: !!f?.bold || thick.has(r), italic: !!f?.italic, under: lined > r.width * 0.6, ...struck > r.width * 0.6 ? { strike: true } : {}, color, shade: marks.find(m => m.own.includes(r))?.color, natural: f?.natural ?? 1.2, drop: f?.drop ?? 0.22 }, key = JSON.stringify(look)
    if (!keys.has(key)) { keys.set(key, looks.length); looks.push(look) }
    r.look = keys.get(key)!
  }
  raised(runs, looks, keys)
  // White lines on a white page are nothing
  const colours = drawn.fills.filter(f => !isWhite(f.color)), shown = (b: Bar) => !isWhite(b.color) || colours.some(f => inside({ x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 }, f.rect, 2))
  drawn.down = drawn.down.filter(shown)
  drawn.across = drawn.across.filter(b => !under.has(b) && shown(b))
  drawn.fills = drawn.fills.filter(f => !marks.some(m => m.rect === f.rect))
  page.cleanup?.()
  const letters = seen?.letters ?? new Map<string, Letters>()
  for (const [id, own] of drawn.letters) if (faces[id]?.name) addLetters(letters, faces[id].name, own)
  const sides: Parts['sides'] = {}
  if (!side) for (const [way, by] of [['up', 90], ['down', 270]] as const) if (drawn.aslant.some(a => a.way === way)) sides[way] = await partsOf(pdfDoc, n, OPS, turn + by, true)
  // Some files do not say which letters they show. Pages that were scanned have none
  const said = runs.map(r => r.str).join('').replace(/\s/g, ''), odd = said.replace(/[^\x00-\x1f\x7f-\x9f\ufffd\ue000-\uf8ff]/g, '').length, bare = said ? odd > said.length * 0.3 : drawn.art.some(a => a.width * a.height > width * height * 0.8)
  return { width, height, runs: bare ? [] : runs, looks, drawn, letters, sides: bare ? {} : sides, turn, bare, lean: seen?.lean }
}

export const linesOf = (runs: Run[], way: Way, apart?: number): ReadLine[] => runs.length ? groupIntoLines(runs, apart).map(l => readLine(l, way)).filter(l => l.text.trim()) : []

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
  // What is a part of the row above it begins a step further in
  for (let col = 0; col < grid.xs.length - 1; col++) {
    const own = cells.flatMap(c => { const b = c.blocks[0]; return c.col === col && c.cols === 1 && c.blocks.length === 1 && b.rows === 1 && b.align === 'start' && b.way === way && !b.mark && !b.tabs.length ? [{ b, gap: way === 'rtl' ? right(c.rect) - right(b.rect) : b.rect.x - c.rect.x }] : [] }), steps: number[][] = []
    for (const { gap } of [...own].sort((x, y) => x.gap - y.gap)) { const l = steps[steps.length - 1]; if (l && gap - l[0] < 1.6) l.push(gap); else steps.push([gap]) }
    if (own.length < 5 || steps.length < 2 || steps.length > 5 || steps[0].length < 2 || steps.filter(l => l.length < 2).length > 1) continue
    for (const { b, gap } of own) if (gap - steps[0][0] > Math.max(3, b.size * 0.4)) b.indent = gap - steps[0][0]
  }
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
      // A line in the middle over the columns, or under them, is of none of them
      const mid = (i: Item) => !!i.line && Math.abs(i.rect.x + i.rect.width / 2 - (x0 + x1) / 2) < 3, top = (o: Item[]) => Math.min(...o.map(i => i.rect.y)), end = (o: Item[]) => Math.max(...o.map(i => bottom(i.rect)))
      const out = [...l.filter(i => mid(i) && (bottom(i.rect) < top(r) || i.rect.y > end(r))), ...r.filter(i => mid(i) && (bottom(i.rect) < top(l) || i.rect.y > end(l)))]
      for (const o of [l, r]) for (let k = o.length; k--;) if (out.includes(o[k])) o.splice(k, 1)
      if (l.length < 3 || r.length < 3) continue
      // One over the other is not one beside the other
      const span = (o: Item[]) => ({ y0: Math.min(...o.map(i => i.rect.y)), y1: Math.max(...o.map(i => bottom(i.rect))) }), sl = span(l), sr = span(r)
      if (Math.min(sl.y1, sr.y1) - Math.max(sl.y0, sr.y0) < Math.min(sl.y1 - sl.y0, sr.y1 - sr.y0) * 0.5) continue
      const gap = Math.min(...r.map(i => i.rect.x)) - Math.max(...l.map(i => right(i.rect)))
      const wl = middle(l.map(i => i.rect.width)), wr = middle(r.map(i => i.rect.width)), low = (i: Item) => bottom(i.rect)
      // Short lines beside long ones are a side of their own only where they do not stand in line with them, as the parts of a table do
      const side = Math.max(wl, wr) > h * 14 && Math.min(wl, wr) > h * 2.5 && gap > h * 0.9 && (([a, b]) => a.length > 3 && b.length > 7 && a.filter(i => i.line && b.some(o => o.line && Math.abs(low(o) - low(i)) < 1.2)).length < a.length * 0.5)(wl < wr ? [l, r] : [r, l])
      if (gap < h * 0.7 || (wl < h * 7 || wr < h * 7) && !side) continue
      const count = Math.min(l.length, r.length)
      if (!best || count > best.count || (count === best.count && gap > best.gap + 1)) best = { x, from: Math.min(sl.y0, sr.y0) - 0.1, to: Math.max(sl.y1, sr.y1) + 0.1, count, gap }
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

/** Which of them are near each other, one through the other. */
export function clusters(rects: Rect[], slack: number): number[][] {
  const order = rects.map((_, i) => i).sort((a, b) => rects[a].x - rects[b].x), up = rects.map((_, i) => i), root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i }
  let open: number[] = []
  for (const i of order) {
    open = open.filter(j => right(rects[j]) + slack >= rects[i].x)
    for (const j of open) if (touch(rects[i], rects[j], slack)) up[root(i)] = root(j)
    open.push(i)
  }
  const out = new Map<number, number[]>()
  rects.forEach((_, i) => { const r = root(i); (out.get(r) ?? out.set(r, []).get(r)!).push(i) })
  return [...out.values()]
}
/** All that touch made one, until none do. */
function joined(rects: Rect[], slack: number): Rect[] {
  for (;;) { const next = clusters(rects, slack).map(c => c.map(i => rects[i]).reduce(unite)); if (next.length === rects.length) return next; rects = next }
}

/** Many small pieces near each other, to the sides and down, are one drawing with what is written in it. */
function pieces(grids: Grid[], drawn: Drawn, runs: Run[], h: number, wide: number): Rect[] {
  const boxes = grids.filter(g => g.cells.length < 5 && frame(g).width < wide * 0.3).map(frame), art = drawn.art.filter(a => Math.max(a.width, a.height) < h * 12)
  if (art.length < 6) return []
  const bars = [...drawn.across, ...drawn.down].filter(b => b.x1 - b.x0 < wide * 0.4).map(b => ({ x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 })), all = [...art, ...boxes, ...bars], places = (n: number[]) => new Set(n.map(v => Math.round(v / h / 1.5))).size
  return clusters(all, h * 0.8).flatMap(c => {
    const own = c.filter(i => i < art.length).map(i => art[i]), rect = c.map(i => all[i]).reduce(unite)
    if (own.length < 6 || rect.width < h * 4 || rect.height < h * 4 || places(own.map(a => a.x + a.width / 2)) < 3 || places(own.map(a => a.y + a.height / 2)) < 3) return []
    // Not where whole lines are written over it, or a table is
    if (runs.some(r => r.width > h * 14 && inside(r, rect, 0)) || grids.some(g => g.cells.length > 4 && touch(frame(g), rect))) return []
    return [rect]
  })
}

/** Lines across that something was drawn over, and hardly anything written between them, are of a chart. */
function charts(grids: Grid[], drawn: Drawn, runs: Run[], h: number): Rect[] {
  return grids.flatMap(g => {
    const box = frame(g), over = drawn.art.filter(a => a.width > h * 4 && a.height > h * 2 && touch(a, box) && a.width < box.width * 1.5 && Math.min(right(a), right(box)) - Math.max(a.x, box.x) > a.width * 0.6)
    if (over.length < 1 || g.cells.length < 3 || g.cells.filter(c => runs.some(r => inside(r, c.rect, 0))).length > g.cells.length * 0.4 || Math.max(...over.map(a => a.width * a.height)) < box.width * box.height * 0.2) return []
    const all = [box, ...over].reduce(unite)
    return [runs.filter(r => touch(all, r, h * 1.2) && r.width < all.width * 0.5).reduce((u: Rect, r) => unite(u, { x: r.x, y: r.y, width: r.width, height: r.height }), all)]
  })
}

/** A drawing with numbers beside it one over the other, or under it one after the other, is a graph with its scale, and what is written around it belongs to it. */
function graphs(drawn: Drawn, runs: Run[], h: number, size: number): Rect[] {
  const marks = runs.filter(r => r.str.trim().length < 9 && /\d/.test(r.str) && !/\p{L}{3}/u.test(r.str)), box = (r: Run): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height })
  return joined(drawn.art.filter(a => a.width * a.height < size * 0.4), 1).filter(a => a.width > h * 6 && a.height > h * 4).flatMap(a => {
    const beside = marks.filter(r => r.y > a.y - h * 2.5 && bottom(r) < bottom(a) + h * 2.5 && (right(r) < a.x + h && right(r) > a.x - h * 3.5 || r.x > right(a) - h && r.x < right(a) + h * 3.5))
    const below = marks.filter(r => r.x > a.x - h * 2.5 && right(r) < right(a) + h * 2.5 && r.y > bottom(a) - h && r.y < bottom(a) + h * 5)
    const line = [...[(r: Run) => right(r), (r: Run) => r.x].map(f => beside.map(r => beside.filter(o => Math.abs(f(o) - f(r)) < 1.5))), below.map(r => below.filter(o => Math.abs(o.baseline - r.baseline) < 1))].flat().sort((x, z) => z.length - x.length)[0]
    if (!line || line.length < 4 || new Set(line.map(r => Math.round(r.y / 3) + ',' + Math.round(r.x / 3))).size < 4) return []
    let all = [a, ...line.map(box)].reduce(unite)
    for (let i = 0; i < 2; i++) all = runs.filter(r => touch(all, r, h * 0.9) && r.width < all.width * 0.45 && r.str.trim().length < 24).reduce((u: Rect, r) => unite(u, box(r)), all)
    return [all]
  })
}

/** Boxes beside each other with arrows or lines between them are a drawing, and Word has no better way to say it. */
function diagram(grids: Grid[], drawn: Drawn, h: number, runs: Run[]): Rect | null {
  const boxes = grids.filter(g => g.cells.length === 1).map(frame)
  // Boxes that hold whole paragraphs are the parts of a page
  if (boxes.some(b => runs.reduce((n, r) => inside(r, b, 1) ? n + r.str.trim().length : n, 0) > 500)) return null
  if (boxes.length < 3 || !boxes.some(a => boxes.some(b => Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > h * 0.8 && (right(a) < b.x || right(b) < a.x)))) return null
  const all = boxes.reduce(unite), of = (r: Rect) => touch(r, all) && !boxes.some(b => touch(r, b, -2)), bars = [...drawn.across, ...drawn.down].map(b => ({ x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 }))
  const links = [...drawn.art, ...bars.filter(b => boxes.filter(o => touch(o, b, 3)).length > 0 && !boxes.some(o => inside(b, o, 3)))].filter(of)
  if (links.length < 2 || grids.some(g => g.cells.length > 1 && touch(frame(g), all))) return null
  return [all, ...drawn.art.filter(a => touch(a, all, h)), ...bars.filter(b => touch(b, all) && Math.max(b.width, b.height) < Math.max(all.width, all.height) * 1.3)].reduce(unite)
}

/** Colours that nothing is written on are drawings, and so are the lines that hold them together, as those of a chart do. */
function shapes({ runs, drawn, h, grids, size }: Known): Rect[] {
  // What is in a cell with room around it on all sides is no colour of the cell
  const apart = (f: Rect) => grids.some(g => g.cells.some(c => inside(f, c.rect, 0) && off(f, c.rect).filter(d => d > 2).length > 2)) && !runs.some(r => touch(r, f))
  const free = drawn.fills.filter(f => !isWhite(f.color) && f.rect.width * f.rect.height < size * 0.8 && (!grids.some(g => touch(frame(g), f.rect, -1)) || apart(f.rect))), written = free.filter(f => runs.some(r => inside(r, f.rect, 0)))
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

/** Lines that are left to be written on, beside a word or over the name of who signs there. They are written here as they are typed: a row of low lines. */
function blanks({ runs, drawn, grids, h }: Known, looks: Look[], wide: number, tables: Rect[]): { runs: Run[]; used: Set<Bar> } {
  const used = new Set<Bar>(), out: Run[] = [], again = new Map<Run, Run>(), under = new Map<number, number>()
  const row = (from: number, to: number, baseline: number, like: Run) => {
    const size = like.size ?? 10, plain = looks[like.look ?? 0], each = size * 0.556, n = Math.floor((to - from) / each - 0.4)
    if (n < 2) return
    let look = looks.findIndex(l => l.font === 'Arial' && l.size === plain.size && l.color === plain.color && !l.bold && !l.italic && !l.under && !l.rise && !l.strike && !l.shade)
    if (look < 0) look = looks.push({ ...plain, font: 'Arial', serif: false, bold: false, italic: false, under: false, rise: undefined, strike: undefined, shade: undefined }) - 1
    out.push({ ...like, str: '_'.repeat(n), x: from, width: to - from, y: baseline - like.baseline + like.y, baseline, look, index: undefined })
  }
  const art = drawn.art.filter(a => a.width > h * 2 && a.height > h * 1.5)
  for (const b of drawn.across) {
    const y = (b.y0 + b.y1) / 2, long = b.x1 - b.x0
    if (long < h * 1.2 || long > wide * 0.75 || b.thick > 2.2 || art.some(a => touch(a, { x: b.x0, y, width: long, height: 0.1 }, 2))) continue
    if (grids.some(g => b.x0 < g.xs[g.xs.length - 1] - 2 && b.x1 > g.xs[0] + 2 && g.ys.some(v => Math.abs(v - y) < 2)) || drawn.down.some(d => (Math.abs(d.x0 - b.x0) < 2.5 || Math.abs(d.x0 - b.x1) < 2.5) && d.y0 < y + 2 && d.y1 > y - 2)) continue
    // A line that another goes on from is of the cells of a table
    if (drawn.across.some(o => o !== b && Math.abs((o.y0 + o.y1) / 2 - y) < 0.8 && o.x1 - o.x0 > h * 3 && long > h * 3 && Math.min(Math.abs(o.x0 - b.x1), Math.abs(o.x1 - b.x0)) < 1.5)) continue
    const over = (r: Run) => Math.min(b.x1, right(r)) - Math.max(b.x0, r.x), size = (r: Run) => r.size ?? 10
    const beside = runs.filter(r => y - r.baseline > -size(r) * 0.12 && y - r.baseline < size(r) * 0.4 && Math.max(r.x - b.x1, b.x0 - right(r)) < size(r) * 14)
    // A box to write in, with its line a little lower, right after the word that asks for it
    if (!beside.length && !drawn.across.some(o => o !== b && Math.abs((o.y0 + o.y1) / 2 - y) < h * 3 && o.x0 < b.x1 && o.x1 > b.x0) && !tables.some(t => touch(t, { x: b.x0, y, width: long, height: 0.1 }, h))) beside.push(...runs.filter(r => y - r.baseline >= size(r) * 0.4 && y - r.baseline < size(r) * 0.6 && over(r) <= 1 && Math.max(r.x - b.x1, b.x0 - right(r)) < size(r) && !runs.some(o => over(o) > 1 && Math.abs(o.baseline - r.baseline) < size(r))))
    if (beside.length) {
      const like = beside.reduce((a, r) => Math.max(r.x - b.x1, b.x0 - right(r)) < Math.max(a.x - b.x1, b.x0 - right(a)) ? r : a), on = beside.filter(r => over(r) > 1).sort((a, r) => a.x - r.x)
      // One line under some words that stand apart is of a table
      if (on.some((r, i) => i && r.x - right(on[i - 1]) > size(r) * 1.5)) continue
      let from = b.x0
      const before = out.length
      for (const r of [...on, null]) { row(from, r ? r.x - 1 : b.x1, like.baseline, like); if (r) from = Math.max(from, right(r) + 1) }
      if (out.length === before) continue
      // What was written on it stays on it
      for (const r of on) if (over(r) > r.width * 0.7 && !looks[r.look ?? 0].under) {
        const known = under.get(r.look ?? 0) ?? looks.push({ ...looks[r.look ?? 0], under: true }) - 1
        under.set(r.look ?? 0, known); again.set(r, { ...r, look: known })
      }
      used.add(b)
      continue
    }
    if (long < h * 3 || long > wide * 0.5 || tables.some(t => touch(t, { x: b.x0, y, width: long, height: 0.1 }, h))) continue
    const name = runs.filter(r => r.y > y - 1 && r.y < y + h * 1.4 && over(r) > 0).sort((a, r) => a.y - r.y)[0]
    const row_ = name ? runs.filter(r => Math.abs(r.baseline - name.baseline) < 2 && over(r) > 0).sort((a, r) => a.x - r.x) : []
    // Nobody writes a name under a line that has something just over it, or some words apart under it
    if (!name || name.x < b.x0 - h || right(name) > b.x1 + h || row_.some((r, i) => i && r.x - right(row_[i - 1]) > h) || runs.some(r => r.baseline < y && r.baseline > y - h * 1.8 && over(r) > 0)) continue
    row(b.x0, b.x1, y - size(name) * 0.1, name)
    used.add(b)
  }
  return { runs: [...runs.map(r => again.get(r) ?? r), ...out], used }
}

/** How a page is built, from what is printed on it. */
export function layoutOf({ width, height, runs: printed, looks, drawn: lines_, turn, bare, lean }: Parts, known?: { both?: boolean }): PageLayout {
  if (bare) return { width, height, way: 'ltr', room: { x0: 0, x1: width }, sections: [{ bare, columns: [{ room: { x0: width * 0.12, x1: width * 0.88 }, blocks: [{ kind: 'picture', rect: { x: 0, y: 0, width, height }, align: 'start', beside: 'page' }] }] }], habits: { pitch: 1.2, both: false, way: 'ltr' }, backs: [], turn }
  let runs = printed, drawn = lines_
  const gauge = gaugeOf(runs), way = wayOfPage(runs), h = runs.length ? middle(runs.map(r => r.height)) : 12, page = { x: 0, y: 0, width, height }
  // Small round things are dots of a list. A picture of the whole page is what the page was scanned as.
  const dots: Dot[] = drawn.art.filter(a => a.width < h * 0.7 && a.height < h * 0.7 && a.width > 1).map(rect => ({ rect }))
  const grids = ruledGrids(drawn, page).filter(g => { const box = { x: g.xs[0], y: g.ys[0], width: g.xs[g.xs.length - 1] - g.xs[0], height: g.ys[g.ys.length - 1] - g.ys[0] }; return runs.some(r => inside(r, box, 0)) })
  boxes({ runs, drawn, h, way, grids, size: width * height })
  const boxOf = (g: Grid): Rect => ({ x: g.xs[0], y: g.ys[0], width: g.xs[g.xs.length - 1] - g.xs[0], height: g.ys[g.ys.length - 1] - g.ys[0] })
  const whole = diagram(grids, drawn, h, runs), drawing = joined([...whole ? [whole] : [], ...pieces(grids, drawn, runs, h, width), ...charts(grids, drawn, runs, h), ...graphs(drawn, runs, h, width * height)], 0)
  for (let i = grids.length; i--;) if (drawing.some(d => inside(boxOf(grids[i]), d, 0))) grids.splice(i, 1)
  const lines0 = drawn.across.length ? blanks({ runs, drawn, h, way, grids, size: width * height }, looks, width, looseGrids(linesOf(runs, way, 0.55), drawn, new Set<Bar>()).map(frame)) : null
  if (lines0?.used.size) { runs = lines0.runs; drawn = { ...drawn, across: drawn.across.filter(b => !lines0.used.has(b)) } }
  const free = runs.filter(r => !grids.some(g => inside(r, boxOf(g), 0)))
  let art: Rect[] = [...drawing, ...drawn.art.filter(a => (a.width >= h * 0.7 || a.height >= h * 0.7) && a.width * a.height < width * height * 0.8), ...shapes({ runs, drawn, h, way, grids, size: width * height })]
  // Where whole lines are written on a picture, it is what is behind them
  const under = (a: Rect) => {
    const own = runs.filter(r => inside(r, a, 0) && /[\p{L}\p{N}]/u.test(r.str) && !drawing.some(d => inside(r, d, 0)))
    if (!own.length || drawing.some(d => inside(a, d, 1))) return false
    const lines = linesOf(own, way), words = lines.filter(l => l.text.trim().length > 24 && /\p{L}{3}/u.test(l.text) || (l.text.match(/\p{L}{2,}/gu)?.length ?? 0) > 3), room = own.reduce((n, r) => n + r.width * r.height, 0) / (a.width * a.height)
    return words.length > 1 || own.length > 24 && room > 0.1 || a.height < h * 3 && lines.length === 1 && lines[0].rect.width > a.width * 0.5 && /\p{L}{3}/u.test(lines[0].text)
  }
  const large = art.filter(a => a.width > h * 12 && a.height > h * 6 && !drawing.includes(a) && under(a))
  art = art.filter(a => !large.includes(a))
  // Letters that were drawn, and not written, are a word when they stand beside each other
  const letters = drawn.art.filter(a => Math.max(a.width, a.height) < h * 3 && Math.max(a.width, a.height) > 1 && !drawing.some(d => touch(d, a))), words = clusters(letters.map(a => ({ ...a, x: a.x - h * 0.3, width: a.width + h * 0.6 })), 0.5).filter(c => c.length > 2).map(c => c.map(i => letters[i])).filter(c => { const all = c.reduce(unite); return all.width > all.height && !runs.some(r => touch(r, all, -1)) })
  if (words.length) art = [...art.filter(a => !words.some(w => w.includes(a))), ...words.map(w => w.reduce(unite))]
  art = joined(art, 3).filter(a => a.width > 6 && a.height > 6)
  // The empty side of a picture may reach under the text beside it
  art = art.map(a => {
    if (drawing.some(d => touch(d, a))) return a
    const by = runs.filter(r => touch(r, a) && !inside(r, a, 0) && r.width > h * 3 && r.y > a.y - h && bottom(r) < bottom(a) + h), l = by.filter(r => right(r) < a.x + a.width * 0.25), z = by.filter(r => r.x > right(a) - a.width * 0.25)
    const x0 = l.length > 2 ? Math.max(...l.map(right)) + 1 : a.x, x1 = z.length > 2 ? Math.min(...z.map(r => r.x)) - 1 : right(a)
    return x0 === a.x && x1 === right(a) ? a : { ...a, x: x0, width: x1 - x0 }
  })
  const sheet = drawn.art.some(a => a.width * a.height >= width * height * 0.8) && drawn.inks.length > runs.length * 0.3 ? [page] : [], backs = (sheet.length ? sheet : [...joined(large, 0), ...art.filter(a => !drawing.some(d => touch(d, a)) && under(a))]).map((rect): Picture => ({ kind: 'picture', rect, align: 'start', beside: 'back' }))
  if (sheet.length) art = art.filter(a => drawing.some(d => touch(d, a)))
  else art = art.filter(a => !backs.some(b => b.rect === a))
  const rows = rowsIn(linesOf(free, way), way), wide = rows.length ? { x0: Math.min(...rows.map(r => r.x0)), x1: Math.max(...rows.map(r => r.x1)) } : { x0: width * 0.12, x1: width * 0.88 }
  let habits = habitsOf(rows, wide, way)
  if (known?.both) habits.both = true
  const wider = widerIn(drawn.inks)
  habits.wider = wider
  const text = free.filter(r => !art.some(a => inside(r, a, 0))), lines = linesOf(text, way, 1), taken = new Set<Bar>()
  const items: Item[] = [...lines.map(line => ({ rect: line.rect, line })), ...grids.map(g => ({ rect: boxOf(g), block: filled(g, runs.filter(r => inside(r, boxOf(g), 0) && !drawing.some(d => inside(r, d, 0))), way, habits, looks, gauge) })), ...art.map(rect => ({ rect, block: { kind: 'picture' as const, rect, align: 'start' as Align } }))]
  const rules = drawn.across.filter(b => b.x1 - b.x0 > width * 0.15 && !grids.some(g => b.y0 > g.ys[0] - 3 && b.y1 < g.ys[g.ys.length - 1] + 3)).map(b => ({ rect: { x: b.x0, y: b.y0, width: b.x1 - b.x0, height: Math.max(0.1, b.y1 - b.y0) } }))
  // Long lines across keep what they cross from being columns, and are nothing by themselves
  const parts = sectionsOf([...items, ...rules], h, way).map(cols => cols.map(c => c.filter(i => i.line || i.block))).filter(cols => cols.some(c => c.length))
  const room: Room = items.length ? { x0: Math.min(...items.map(i => i.rect.x)), x1: Math.max(...items.map(i => right(i.rect))) } : { x0: width * 0.12, x1: width * 0.88 }
  // Text that is even at one side only does not tell where the other side is. Most pages have the same margin on both.
  const even = way === 'rtl' ? width - room.x1 : room.x0, less = way === 'rtl' ? room.x0 - even : width - even - room.x1
  const far = rows.filter(r => (way === 'rtl' ? r.x0 - room.x0 : room.x1 - r.x1) < h * 1.5).length
  if (!habits.both && less > 0 && (less < width * 0.06 || far < 3 && even < width * 0.25)) { room.seen = { x0: room.x0, x1: room.x1 }; if (way === 'rtl') room.x0 = even; else room.x1 = width - even }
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
      // A picture inside a cell, with no text beside it there, goes with the cell
      for (let i = blocks.length; i--;) {
        const p = blocks[i], home = p.kind === 'picture' ? blocks.flatMap(t => t.kind === 'table' ? t.cells : []).find(c => inside(p.rect, c.rect, 0) && off(p.rect, c.rect).every(d => d > -1.5)) : undefined
        if (p.kind !== 'picture' || !home || home.blocks.some(b => b.rect.y < bottom(p.rect) - 2 && bottom(b.rect) > p.rect.y + 2)) continue
        const [x, z] = off(p.rect, home.rect)
        p.align = Math.abs(x - z) < 6 ? 'center' : (x < z) === (way === 'ltr') ? 'start' : 'end';
        (home.pictures ??= []).push(p); home.pictures.sort((a, b) => a.rect.y - b.rect.y); blocks.splice(i, 1)
        if (home.blocks.length) home.stand = 'top'
      }
      // Of what stands side by side, the highest is a part of the text, and the others stand at their place on the page
      const flow: typeof blocks = []
      const weight = (b: Table | Picture) => b.rect.height * (b.kind === 'table' ? 2.5 : 1)
      for (const b of [...blocks].sort((a, z) => weight(z) - weight(a))) if (flow.some(o => { const both = Math.min(bottom(o.rect), bottom(b.rect)) - Math.max(o.rect.y, b.rect.y); return both > Math.min(h * 0.6, b.rect.height * 0.5) && !(b.kind === 'table' && o.kind === 'table' && both < Math.min(o.rect.height, b.rect.height) * 0.4 && Math.min(right(o.rect), right(b.rect)) - Math.max(o.rect.x, b.rect.x) > Math.min(o.rect.width, b.rect.width) * 0.5) })) b.beside = b.kind === 'table' ? true : 'block'; else flow.push(b)
      for (const b of blocks) if (b.kind === 'table' && !b.beside) {
        // Lines beside a table, where it does not fill the page
        const by = lines.filter(l => { const m = l.rect.y + l.rect.height / 2; return m > b.rect.y + h * 0.3 && m < bottom(b.rect) - h * 0.3 && !loose.some(g => g.lines.some(o => inside(o.rect, l.rect, 0.5))) })
        if (by.length && by.every(o => right(o.rect) <= b.rect.x + 1 || o.rect.x >= right(b.rect) - 1)) b.beside = true
      }
      for (const b of blocks) if (b.kind === 'picture' && !b.beside && b.rect.height < h * 2 && lines.some(l => inside(b.rect, l.rect, 0))) b.beside = 'block'
      for (const b of blocks) if (b.kind === 'picture' && !b.beside) {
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
        const over = left.filter(l => l.rect.y + l.rect.height / 2 < b.rect.y + (b.kind === 'picture' && !b.beside ? b.rect.height / 2 : b.beside === true ? h * 0.3 : 0))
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
  const seen = (list: Para[]) => { for (const p of list) for (const b of [...p.bits, ...p.whole ?? []]) if (/^#[ef].[ef].[ef].$/.test(b.look.color) && !b.look.shade && !backs.some(k => touch(k.rect, p.rect, -1))) b.look = { ...b.look, color: '#000000' } }
  seen(paras)
  for (const b of all) if (b.kind === 'table') for (const c of b.cells) if (!c.fill) seen(c.blocks)
  for (const b of all) if (b.kind === 'table') for (const c of b.cells) settleMarks(c.blocks)
  return { width, height, way, room, sections, habits, backs, turn, lean }
}
