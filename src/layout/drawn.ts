import type { Rect } from '../store/types'

/** A straight line, across the page or down it. Files draw most of them as thin boxes. */
export interface Bar { x0: number; y0: number; x1: number; y1: number; thick: number; color: string }
export interface Fill { rect: Rect; color: string }
/** Where a stretch of text was printed, and in what colour. `y` is where the letters stand. */
export interface Ink { x0: number; x1: number; y: number; color: string; /** Its spaces, and how much wider than the font's they are together, next to the size */ spaces: number; more: number; size: number; /** Its letters as they stand, of text that is not seen */ text?: string }
export interface Drawn { across: Bar[]; down: Bar[]; fills: Fill[]; inks: Ink[]; /** Text that a box was drawn over, and nobody sees */ hidden: Ink[]; /** Text that is there to be found and not to be seen: what was read from a scan */ unseen: Ink[]; /** Pictures and shapes, each by the room it takes */ art: Rect[]; /** How many letters stand upright, and those that do not: the page's operation that writes them, and which way they are read when they are on their side */ flat: number; aslant: Array<{ rect: Rect; op: number; letters: number; way: 'up' | 'down' | null }>; /** How many spaces there are, and how many of them are narrower than the font's */ spaces: number; narrow: number; /** How wide the letters of each font are, in thousandths, and how many of each there are */ letters: Map<string, Letters> }
export type Letters = Map<string, { wide: number; n: number }>
/** What a font says of itself. */
export interface Face { name: string; bold: boolean; italic: boolean; serif: boolean; /** Of a line in it, and how much of that is under the letters, next to its size */ natural: number; drop: number }

type Matrix = number[]
type Box = [number, number, number, number]
const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
const put = (m: Matrix, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
const around = (points: number[][]): Box => { const xs = points.map(p => p[0]), ys = points.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
const both = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]
const rectOf = ([x0, y0, x1, y1]: Box): Rect => ({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 })

/** Anything thinner is a line and not a box. */
const THIN = 2.6
const LEVEL = 0.6

/** A box whose corners are round: most of the way around it is along its sides, as it is not in a circle. */
const softBox = (b: Box, on: number[][]) => {
  const w = b[2] - b[0], h = b[3] - b[1], side = (p: number[], q: number[]) => Math.abs(p[0] - q[0]) < 0.2 && Math.min(Math.abs(p[0] - b[0]), Math.abs(p[0] - b[2])) < 0.3 || Math.abs(p[1] - q[1]) < 0.2 && Math.min(Math.abs(p[1] - b[1]), Math.abs(p[1] - b[3])) < 0.3
  const along = on.reduce((n, p, i) => { const q = on[(i + 1) % on.length]; return side(p, q) ? n + Math.hypot(p[0] - q[0], p[1] - q[1]) : n }, 0)
  return Math.min(w, h) > 8 && along > (w + h) * 0.7
}
/** A colour that the white of the page is seen through. */
const mixed = (color: string, seen: number) => seen > 0.98 || !/^#[0-9a-f]{6}$/.test(color) ? color : '#' + [1, 3, 5].map(i => Math.round(255 - (255 - parseInt(color.slice(i, i + 2), 16)) * seen).toString(16).padStart(2, '0')).join('')

interface Now { m: Matrix; clip: Box; fill: string; stroke: string; wide: number; seen: number; size: number; way: number; letters: number; words: number; scale: number; lead: number; rise: number; unit: number; font: string; /** What is under it is seen through it */ mixed?: boolean; /** Its text is written and not drawn */ unseen?: boolean }

/** Word writes the colour of a cell in pieces: its text, and what is around it. Pieces of one row that touch each other are one. */
function oneColour(all: Fill[]): Fill[] {
  const out: Fill[] = [], near = (a: number, b: number) => Math.abs(a - b) < 0.7
  for (const f of [...all].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)) {
    const o = out.findLast(o => o.color === f.color && near(o.rect.y, f.rect.y) && near(o.rect.height, f.rect.height) && f.rect.x < o.rect.x + o.rect.width + 0.7 && f.rect.x + f.rect.width > o.rect.x - 0.7)
    if (!o) { out.push({ ...f }); continue }
    const x = Math.min(o.rect.x, f.rect.x)
    o.rect = { x, y: Math.min(o.rect.y, f.rect.y), width: Math.max(o.rect.x + o.rect.width, f.rect.x + f.rect.width) - x, height: Math.max(o.rect.height, f.rect.height) }
  }
  return out
}

/** Every line, box, picture and colour of a page, where it is seen. `turn` is how the page is shown. */
export async function drawnOn(page: any, OPS: Record<string, number>, turn = page.rotate): Promise<Drawn> {
  const view = page.getViewport({ scale: 1, rotation: turn }), { fnArray, argsArray } = await page.getOperatorList()
  const out: Drawn = { across: [], down: [], fills: [], inks: [], hidden: [], unseen: [], art: [], flat: 0, aslant: [], spaces: 0, narrow: 0, letters: new Map() }, whole: Box = [0, 0, view.width, view.height]
  let now: Now = { m: view.transform, clip: whole, fill: '#000000', stroke: '#000000', wide: 1, seen: 1, size: 0, way: 1, letters: 0, words: 0, scale: 1, lead: 0, rise: 0, unit: 0.001, font: '' }
  const before: Now[] = []
  let text: Matrix = [1, 0, 0, 1, 0, 0], x = 0, y = 0, lx = 0, ly = 0, cut = false

  const art = (box: Box) => { const b = both(box, now.clip); if (b[2] - b[0] > 0.3 && b[3] - b[1] > 0.3 && now.seen > 0.04) out.art.push(rectOf(b)) }
  const bar = (box: Box, color: string, thick: number) => {
    const b = both(box, now.clip)
    if (b[2] < b[0] || b[3] < b[1] || now.seen < 0.04) return
    const to = { x0: b[0], y0: b[1], x1: b[2], y1: b[3], color, thick }
    if (b[2] - b[0] >= b[3] - b[1]) out.across.push(to); else out.down.push(to)
  }
  const hide = (c: Box) => {
    const under = out.inks.filter(k => k.y - k.size * 0.3 > c[1] && k.y - k.size * 0.3 < c[3] && k.x0 > c[0] - k.size * 0.3 && k.x1 < c[2] + k.size * 0.3)
    if (under.length) { out.hidden.push(...under); out.inks = out.inks.filter(k => !under.includes(k)) }
  }
  const box = (b: Box, ink: string) => {
    const w = b[2] - b[0], h = b[3] - b[1], color = mixed(ink, now.seen)
    if (Math.min(w, h) <= THIN && Math.max(w, h) > THIN || Math.min(w, h) < 6.5 && Math.max(w, h) > Math.min(w, h) * 12) bar(b, color, Math.min(w, h))
    else { const c = both(b, now.clip); if (c[2] - c[0] > THIN && c[3] - c[1] > THIN && now.seen > 0.04) { out.fills.push({ rect: rectOf(c), color }); if (now.seen > 0.95 && !now.mixed) hide(c) } }
  }

  /** The parts of a path: each one's corners, and whether anything in it is round */
  const paths = (d: ArrayLike<number>) => {
    const all: Array<{ at: number[][]; round: boolean; shut: boolean; /** Where its parts meet */ on: number[][] }> = []
    for (let i = 0; i < d.length;) {
      const op = d[i++]
      if (op === 0) { const p = put(now.m, d[i++], d[i++]); all.push({ at: [p], on: [p], round: false, shut: false }) }
      else if (op === 1) { const p = put(now.m, d[i], d[i + 1]), last = all[all.length - 1]; last?.at.push(p); last?.on.push(p); i += 2 }
      else if (op === 2 || op === 3) { const n = op === 2 ? 6 : 4, last = all[all.length - 1]; if (last) { last.round = true; for (let k = 0; k < n; k += 2) last.at.push(put(now.m, d[i + k], d[i + k + 1])); last.on.push(last.at[last.at.length - 1]) } i += n }
      else if (op === 4) { const last = all[all.length - 1]; if (last) last.shut = true }
      else break
    }
    return all
  }
  const level = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) < LEVEL || Math.abs(a[1] - b[1]) < LEVEL
  const drawn = (how: number, d: ArrayLike<number>) => {
    const fills = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(how), strokes = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(how)
    const wide = Math.max(0.3, now.wide * Math.sqrt(Math.abs(now.m[0] * now.m[3] - now.m[1] * now.m[2])))
    const parts = paths(d), [a, z] = parts.map(p => around(p.at))
    // A box inside a box, filled between them, is a frame
    if (fills && parts.length === 2 && parts.every(p => p.round ? softBox(around(p.at), p.on) : p.at.length >= 4 && p.at.length <= 5)) {
      const [o, i] = a[2] - a[0] > z[2] - z[0] ? [a, z] : [z, a], gaps = [i[0] - o[0], i[1] - o[1], o[2] - i[2], o[3] - i[3]]
      if (gaps.every(g => g > -0.1 && g < 8) && Math.max(...gaps) > 0.1) {
        const line = (b: Box, thick: number) => { if (thick > 0.1) bar(b, mixed(now.fill, now.seen), thick) }
        line([o[0], o[1], o[2], i[1]], gaps[1]); line([o[0], i[3], o[2], o[3]], gaps[3]); line([o[0], o[1], i[0], o[3]], gaps[0]); line([i[2], o[1], o[2], o[3]], gaps[2])
        return
      }
    }
    for (const { at, on, round, shut } of parts) {
      const b = around(at), soft = round && softBox(b, on), square = soft || !round && at.length >= 4 && at.length <= 5 && at.every((p, i) => !i || level(at[i - 1], p)) && (at.length === 4 || level(at[4], at[0]))
      if (fills && square) box(b, now.fill)
      else if (fills && at.length > 2) art(b)
      if (!strokes) continue
      const corners = soft ? [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]] : shut && at.length > 2 ? [...at, at[0]] : at
      if (round && !soft || !corners.every((p, i) => !i || level(corners[i - 1], p))) { if (!fills) art([b[0] - wide / 2, b[1] - wide / 2, b[2] + wide / 2, b[3] + wide / 2]); continue }
      for (let i = 1; i < corners.length; i++) {
        const s = around([corners[i - 1], corners[i]]), flat = s[2] - s[0] >= s[3] - s[1]
        if (Math.max(s[2] - s[0], s[3] - s[1]) > 0.5) bar(flat ? [s[0], (s[1] + s[3] - wide) / 2, s[2], (s[1] + s[3] + wide) / 2] : [(s[0] + s[2] - wide) / 2, s[1], (s[0] + s[2] + wide) / 2, s[3]], now.stroke, wide)
      }
    }
  }

  const show = (glyphs: any[], op: number) => {
    const from = x
    if (now.unseen) {
      for (const g of glyphs) if (typeof g === 'number') x -= g * now.size * 0.001 * now.way; else if (g) x += (g.width ?? 0) * now.size * now.unit * now.way + now.letters + (g.isSpace ? now.words : 0)
      const m = times(now.m, text), a = put(m, from * now.scale, y + now.rise), b = put(m, x * now.scale, y + now.rise)
      if (glyphs.some(g => g?.unicode?.trim())) out.unseen.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y: Math.max(a[1], b[1]), color: now.fill, spaces: 0, more: 0, size: now.size * Math.hypot(m[2], m[3]), text: glyphs.map(g => g?.unicode ?? '').join('') })
      return
    }
    let spaces = 0, wider = 0
    const own = out.letters.get(now.font) ?? out.letters.set(now.font, new Map()).get(now.font)!
    glyphs.forEach((g, i) => {
      if (g?.width && g.unicode?.length === 1) { const l = own.get(g.unicode); if (l) l.n++; else own.set(g.unicode, { wide: g.width * now.unit * 1000, n: 1 }) }
      if (g?.unicode === ' ' && g.width && now.size) {
        const next = glyphs[i + 1], more = (typeof next === 'number' ? -next : 0) + (g.isSpace ? now.words / now.size * 1000 : 0)
        const last = glyphs[i - 1]
        spaces++
        wider += (more - (typeof last === 'number' ? last : 0)) / 1000
        out.spaces++
        if (more < -0.05 * g.width) out.narrow++
      }
      // Files that write no spaces leave room for them
      if (typeof g === 'number' && g < -130 && g > -420 && glyphs[i - 1]?.unicode?.trim() && glyphs[i + 1]?.unicode?.trim()) { out.spaces++; if (g > -245) out.narrow++ }
      if (typeof g === 'number') x -= g * now.size * 0.001 * now.way
      else if (g) x += (g.width ?? 0) * now.size * now.unit * now.way + now.letters + (g.isSpace ? now.words : 0)
    })
    const m = times(now.m, text), a = put(m, from * now.scale, y + now.rise), b = put(m, x * now.scale, y + now.rise)
    const letters = glyphs.reduce((n: number, g) => g?.unicode?.trim() ? n + 1 : n, 0), dx = Math.abs(m[0]), dy = Math.abs(m[1]), on = m[1] * now.way * Math.sign(now.scale)
    if (dy <= dx * 0.2) out.flat += letters
    else if (letters && now.seen > 0.04) {
      const tall = now.size, rect = rectOf(around([-0.25, 1].flatMap(k => [from, x].map(at => put(m, at * now.scale, y + now.rise + tall * k)))))
      if (both([rect.x, rect.y, rect.x + rect.width, rect.y + rect.height], now.clip).every((v, i, c) => i < 2 || v > c[i - 2])) out.aslant.push({ rect, op, letters, way: dx > dy * 0.2 ? null : on < 0 ? 'up' : 'down' })
    }
    if (Math.abs(a[1] - b[1]) < Math.abs(a[0] - b[0])) out.inks.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y: Math.max(a[1], b[1]), color: now.fill, spaces, more: wider, size: now.size * Math.hypot(m[2], m[3]) })
  }

  const images = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintSolidColorImageMask])
  for (let i = 0; i < fnArray.length; i++) {
    const a = argsArray[i], f = fnArray[i]
    if (f === OPS.save) before.push({ ...now })
    else if (f === OPS.restore) now = before.pop() ?? now
    else if (f === OPS.transform) now.m = times(now.m, a)
    else if (f === OPS.paintFormXObjectBegin) {
      before.push({ ...now })
      if (a?.[0]) now.m = times(now.m, a[0])
      if (a?.[1]) now.clip = both(now.clip, around([[a[1][0], a[1][1]], [a[1][2], a[1][1]], [a[1][0], a[1][3]], [a[1][2], a[1][3]]].map(p => put(now.m, p[0], p[1]))))
    } else if (f === OPS.paintFormXObjectEnd) now = before.pop() ?? now
    else if (f === OPS.setFillRGBColor) now.fill = String(a[0]).toLowerCase()
    else if (f === OPS.setStrokeRGBColor) now.stroke = String(a[0]).toLowerCase()
    else if (f === OPS.setLineWidth) now.wide = a[0]
    else if (f === OPS.setGState) { for (const [k, v] of a[0] ?? []) { if (k === 'ca') now.seen = v; if (k === 'BM') now.mixed = v !== 'source-over'; if (k === 'LW') now.wide = v; if (k === 'Font') now.size = v[1] } }
    else if (f === OPS.clip || f === OPS.eoClip) cut = true
    else if (f === OPS.constructPath) {
      const d = a[1]?.[0]
      if (d && a[0] !== OPS.endPath) drawn(a[0], d)
      if (cut && d) { const all = paths(d); if (all.length) now.clip = both(now.clip, around(all.flatMap(p => p.at))) }
      cut = false
    } else if (images.has(f) && !(a?.[1] * a?.[2] <= 16)) art(around([[0, 0], [1, 0], [0, 1], [1, 1]].map(p => put(now.m, p[0], p[1]))))
    else if (f === OPS.shadingFill) art(now.clip)
    else if (f === OPS.beginText) { text = [1, 0, 0, 1, 0, 0]; x = y = lx = ly = 0 }
    else if (f === OPS.setFont) {
      const font = page.commonObjs.has(a[0]) ? page.commonObjs.get(a[0]) : null
      now.size = Math.abs(a[1])
      now.font = a[0]
      now.way = a[1] < 0 ? -1 : 1
      now.unit = font?.fontMatrix?.[0] ?? 0.001
    } else if (f === OPS.setCharSpacing) now.letters = a[0]
    else if (f === OPS.setWordSpacing) now.words = a[0]
    else if (f === OPS.setHScale) now.scale = a[0] / 100
    else if (f === OPS.setLeading) now.lead = -a[0]
    else if (f === OPS.setTextRise) now.rise = a[0]
    else if (f === OPS.setTextRenderingMode) now.unseen = a[0] === 3
    else if (f === OPS.setTextMatrix) { text = Array.from(a[0]?.length === 6 ? a[0] : a) as Matrix; x = y = lx = ly = 0 }
    else if (f === OPS.moveText || f === OPS.setLeadingMoveText) { if (f === OPS.setLeadingMoveText) now.lead = a[1]; x = lx += a[0]; y = ly += a[1] }
    else if (f === OPS.nextLine) { x = lx; y = ly += now.lead }
    else if (f === OPS.showText || f === OPS.showSpacedText) show(a[0], i)
  }
  out.fills = oneColour(out.fills)
  return out
}

/** The fonts of a page, by the names its text knows them by. */
export function facesOn(page: any, styles: Record<string, any>): Record<string, Face> {
  const out: Record<string, Face> = {}
  for (const [id, style] of Object.entries(styles)) {
    const f = page.commonObjs.has(id) ? page.commonObjs.get(id) : null, name = String(f?.name ?? '').replace(/^[A-Z]{6}\+/, '')
    const tall = (style.ascent || 0.9) - (style.descent || -0.25)
    out[id] = {
      name,
      bold: !!(f?.bold || f?.black) || /bold|black|heavy|[-,]b(d|i)?$|semibold|demi|-medi(ital|obli)?$|^(cm|sf|ec)bx/i.test(name),
      italic: !!f?.italic || /ital|obli|[-,](it|bi|i)$|^(cm|sf|ec)(ti|bxti|sl|mi)\d/i.test(name),
      serif: !!f?.isSerifFont || style.fontFamily === 'serif' || /times|serif|david|frank|narkis(?!im)|garamond|georgia|cambria|minion|palat|pallad|p052|schlbk|schoolbook|bookman|roman|charter|utopia|baskerville|caslon|bodoni|didot|constantia|^(cm|sf|ec|lm)r\d?|miriam libre/i.test(name) && !/sans/i.test(name),
      natural: tall > 1.02 && tall < 2 ? tall : 1.2, drop: Math.min(0.45, Math.max(0.15, -(style.descent || -0.22))),
    }
  }
  return out
}
