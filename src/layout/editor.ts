import { OPS } from 'pdfjs-dist'
import type { Annotation, Flow, ImageAnnotation, Rect, ShapeAnnotation, Span, TextBoxAnnotation } from '../store/types'
import { baseline, fontOf, needFont, settled, styleOf, widthOf, wrap } from '../edit/text'
import type { Shot } from './docx'
import type { Written } from './document'
import { layoutOf, partsOf, type Block, type PageLayout, type Picture, type Table } from './page'
import { shotsOf } from './shots'
import type { Edge } from './tables'
import { SOFT, type Look, type Para, type Room } from './text'
import { takeTurned, type Said } from './turned'
import { heightsOf } from './widths'
import { newCanvas } from './word'

/**
 * The pages of a document made into objects of the editor: a text box for each
 * paragraph where it stood, the lines and colours of the tables, and the pictures.
 * What was paper becomes a page whose every word can be written over.
 */
type Fresh<T extends Annotation> = Omit<T, 'id' | 'createdAt' | 'pageIndex'>
export type Made = Fresh<TextBoxAnnotation> | Fresh<ShapeAnnotation> | Fresh<ImageAnnotation>
export interface MadePage { width: number; height: number; objects: Made[]; /** Nothing on it could be read, and it is only a picture */ bare: boolean }

const HEBREW = /[א-ת]/
/** One of the app's own typefaces where the computer may have none that is like it. */
const familyOf = (look: Look, text: string) => !look.serif ? 'Arial' : HEBREW.test(text) ? 'Frank Ruhl Libre' : 'Times New Roman'

const scales = new Map<string, number>()
let pen: CanvasRenderingContext2D | null = null
/** How much larger a typeface has to be written here, for its letters to be as high as they are in the one the size was told for. */
function scaleOf(family: string, serif: boolean, hebrew: boolean): number {
  const key = `${family}/${hebrew}`, had = scales.get(key)
  if (had) return had
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = fontOf({ fontFamily: family, fontSize: 100, fontWeight: 'normal', fontStyle: 'normal' }, 200)
  const letters = hebrew ? 'אבחמרת' : 'xzneo', known = heightsOf(serif ? 'Times New Roman' : 'Arial')
  const own = [...letters].reduce((n, l) => n + pen!.measureText(l).actualBoundingBoxAscent / 200, 0), told = [...letters].reduce((n, l) => n + (known.get(l)?.[0] ?? 0) / 1000, 0), by = own && told ? Math.min(1.25, Math.max(0.8, told / own)) : 1
  scales.set(key, by)
  return by
}

interface Place { /** From where to where its lines may go */ room: Room; part: number; column: number; cell?: Flow['cell']; /** What stands on its side, by the angle, and where its middle comes to on the page */ on?: { deg: number; at: (r: Rect) => Rect } }

/** The text of a paragraph, and what in it looks different from most of it. */
function wordsOf(p: Para) {
  const main = p.bits.reduce((a, b) => b.text.trim().length > a.text.trim().length ? b : a).look, spans: Span[] = []
  let text = ''
  for (const { text: t, look } of p.bits) {
    const from = text.length, more: Partial<Span> = {}
    text += t
    if (!t.trim()) continue
    if (look.bold !== main.bold) more.fontWeight = look.bold ? 'bold' : 'normal'
    if (look.italic !== main.italic) more.fontStyle = look.italic ? 'italic' : 'normal'
    if (look.under !== main.under || !look.strike !== !main.strike) more.textDecoration = lines(look)
    if (look.color !== main.color) more.color = look.color
    if (look.shade) more.backgroundColor = look.shade
    if (Object.keys(more).length) spans.push({ from, to: text.length, ...more })
  }
  return { main, text, spans }
}
const lines = (l: Look) => l.under ? 'underline' : l.strike ? 'line-through' : 'none'

/** The text boxes of a paragraph: one for its text, and one for the mark of a list or for each part of a line that is written apart. */
async function boxesOf(p: Para, place: Place, pitch: number, page: { width: number; height: number }): Promise<Array<Fresh<TextBoxAnnotation>>> {
  const { main, text, spans } = wordsOf(p), rtl = p.way === 'rtl', { room } = place, all = p.bits.map(b => b.text).join('') + (p.mark?.text ?? '')
  const family = familyOf(main, all), hebrew = HEBREW.test(all), cut = room.cuts?.find(c => p.first > c.y0 && p.first < c.y1) ?? room
  await needFont({ fontFamily: family, fontWeight: main.bold ? 'bold' : 'normal', fontStyle: main.italic ? 'italic' : 'normal', fontSize: 12 } as TextBoxAnnotation)
  const by = scaleOf(family, main.serif, hebrew), fontSize = Math.abs(by - 1) < 0.03 ? main.size : Math.round(main.size * by * 2) / 2
  const base = { type: 'textbox' as const, fontFamily: family, fontSize, fontWeight: main.bold ? 'bold' : 'normal', fontStyle: main.italic ? 'italic' : 'normal', textDecoration: lines(main) as TextBoxAnnotation['textDecoration'], color: main.color, direction: p.way, padding: 0, lineHeight: Math.round((p.pitch || pitch * p.size) / fontSize * 1000) / 1000 }
  const out: Array<Fresh<TextBoxAnnotation>> = []
  const put = (content: string, x0: number, x1: number, more: Partial<TextBoxAnnotation>, first = p.first) => {
    const a = { ...base, content, align: 'start' as const, id: '', createdAt: 0, pageIndex: 0, ...more, rect: { x: x0, y: 0, width: x1 - x0, height: 0 } } as TextBoxAnnotation, { padY } = styleOf(a)
    const { id: _i, createdAt: _c, pageIndex: _p, ...box } = settled(a, page), y = first - padY - baseline(a), rect = { ...box.rect, y }
    const flow: Flow = { part: place.part, column: place.column, y, height: rect.height, at: first - p.size * 0.35, low: first + p.last - p.first + p.size * 0.05, cell: place.cell }
    if (!place.on) return void out.push({ ...box, rect, flow })
    // Turned around its own middle
    const seen = place.on.at(rect)
    out.push({ ...box, rect: { ...rect, x: seen.x + (seen.width - rect.width) / 2, y: seen.y + (seen.height - rect.height) / 2 }, rotation: place.on.deg })
  }
  const edge = (from: number) => rtl ? cut.x1 - from : cut.x0 + from
  /** Text that begins here and is as wide as it was, and grows with what is written in it */
  const alone = (content: string, at: number, wide: number | null, more: Partial<TextBoxAnnotation> = {}) => {
    const own = widthOf({ ...base, letterSpacing: 0 } as TextBoxAnnotation, content), letterSpacing = wide ? fit((wide - own) / Math.max(1, content.length), fontSize) : 0, width = own + letterSpacing * content.length + 1
    put(content, rtl ? at - width : at, rtl ? at : at + width, { autoWidth: true, letterSpacing, ...more })
  }
  if (p.mark) {
    // The typeface may be wider here than it was. The mark then stands a little further out, and not against the text
    const near = widthOf({ ...base, letterSpacing: 0 } as TextBoxAnnotation, p.mark.text) + fontSize * 0.25 - (p.indent - p.mark.at)
    alone(p.mark.text, edge(p.mark.at - (p.indent > p.mark.at ? Math.max(0, Math.min(near, fontSize * 0.4)) : 0)), null)
  }

  if (text.includes('\t')) {
    let from = 0
    text.split('\t').forEach((part, i) => {
      const own = spans.filter(s => s.from < from + part.length && s.to > from).map(s => ({ ...s, from: Math.max(0, s.from - from), to: Math.min(part.length, s.to - from) }))
      from += part.length + 1
      if (part.trim()) alone(part.replace(/ +$/, ''), i ? edge(p.tabs[Math.min(i, p.tabs.length) - 1]) : p.mark ? edge(p.indent) : rtl ? p.rect.x + p.rect.width : p.rect.x, null, own.length ? { spans: own } : {})
    })
    return out
  }

  // From its first letter to the end of its room, so that what is written in it more goes on to the next line
  const start = p.mark ? edge(p.indent) : rtl ? p.rect.x + p.rect.width : p.rect.x, far = rtl ? p.rect.x : p.rect.x + p.rect.width
  let x0: number, x1: number
  if (p.align === 'center') { const mid = p.rect.x + p.rect.width / 2, half = Math.max(p.rect.width / 2, Math.min(mid - cut.x0, cut.x1 - mid)); x0 = mid - half; x1 = mid + half }
  else if (p.align === 'end') { x0 = rtl ? p.rect.x : Math.min(cut.x0, p.rect.x); x1 = rtl ? Math.max(cut.x1, p.rect.x + p.rect.width) : p.rect.x + p.rect.width }
  else {
    const to = p.align === 'both' && p.rows > 1 ? far : rtl ? Math.min(cut.x0, far) : Math.max(cut.x1, far)
    x0 = rtl ? to : start; x1 = rtl ? start : to
  }
  const align = p.align === 'center' ? 'center' : p.align === 'both' ? 'justify' : p.align === 'end' ? (rtl ? 'left' : 'right') : 'start'
  // The first line begins further in: with spaces half as wide as a letter is high, which stay as they are where a line is spread
  const step = '\u2002', space = widthOf({ ...base, letterSpacing: 0 } as TextBoxAnnotation, step), lead = p.lead > space * 1.5 && p.rows > 1 ? Math.round(p.lead / space) : 0
  const content = step.repeat(lead) + text.split(SOFT).join(''), moved = spans.map(s => ({ ...s, from: s.from + lead, to: s.to + lead })), more: Partial<TextBoxAnnotation> = { align, ...moved.length ? { spans: moved } : {} }
  if (moved.length) await needFont({ ...base, spans: moved } as TextBoxAnnotation)
  const wide = [...p.wide]
  if (p.mark) wide[0] -= Math.max(0, p.indent - p.mark.at)
  const letterSpacing = asItWas({ ...base, ...more, content } as TextBoxAnnotation, x1 - x0, p.ends.map(n => n + lead), wide, p.align === 'both')
  put(content, x0, x1, { ...more, letterSpacing })
  return out
}

const fit = (by: number, size: number) => Math.round(Math.max(-0.06, Math.min(0.1, by / size)) * size * 100) / 100

/** How far apart the letters have to be for the lines to end where they did, in a typeface that is not quite the same. */
function asItWas(a: TextBoxAnnotation, room: number, ends: number[], wide: number[], even: boolean): number {
  const own = (n: number) => widthOf({ ...a, letterSpacing: 0 }, a.content.slice(n ? ends[n - 1] : 0, ends[n]).trim())
  // A line that was spread to the edge does not tell how wide its letters are
  const tell = ends.map((_, i) => i).filter(i => !even || i === ends.length - 1), from = ends.map((e, i) => e - (i ? ends[i - 1] : 0))
  const first = fit(tell.reduce((n, i) => n + wide[i] - own(i), 0) / Math.max(1, tell.reduce((n, i) => n + from[i], 0)), a.fontSize)
  if (ends.length < 2) {
    // It was one line, and stays one
    const most = (room - own(0)) / Math.max(1, a.content.length)
    return Math.max(-0.08 * a.fontSize, Math.min(first, Math.floor(most * 100) / 100))
  }
  let best = first, off = Infinity
  for (let k = 0; k < 33; k++) {
    const letterSpacing = Math.round((first + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * a.fontSize * 0.004) * 1000) / 1000, now = wrap({ ...a, letterSpacing }, room + 0.01)
    const miss = Math.abs(now.length - ends.length) * 1000 + now.reduce((n, l, i) => n + (i < ends.length ? Math.abs(l.at + l.text.trimEnd().length - ends[i]) : 0), 0)
    if (miss < off - 0.5) { off = miss; best = letterSpacing }
    if (off <= ends.length) break
  }
  return best
}

/** The lines of a table, each once and whole, and the colours of its cells. */
function linesIn(t: Table, part: number, column: number): Array<Fresh<ShapeAnnotation>> {
  const out: Array<Fresh<ShapeAnnotation>> = [], sides = new Map<string, { edge: Edge; flat: boolean; at: number; own: Array<[number, number]> }>()
  for (const c of t.cells) if (c.fill) out.push(solid(c.rect, c.fill, part, column))
  const add = (edge: Edge | undefined, flat: boolean, at: number, from: number, to: number) => {
    if (!edge) return
    const key = `${flat}/${at.toFixed(1)}/${edge.thick}/${edge.color}`, s = sides.get(key)
    if (s) s.own.push([from, to]); else sides.set(key, { edge, flat, at, own: [[from, to]] })
  }
  for (const { rect: r, top, bottom, left, right } of t.cells) { add(top, true, r.y, r.x, r.x + r.width); add(bottom, true, r.y + r.height, r.x, r.x + r.width); add(left, false, r.x, r.y, r.y + r.height); add(right, false, r.x + r.width, r.y, r.y + r.height) }
  for (const { edge, flat, at, own } of sides.values()) {
    const whole: Array<[number, number]> = []
    for (const [a, z] of own.sort((x, y) => x[0] - y[0])) { const l = whole[whole.length - 1]; if (l && a <= l[1] + 1) l[1] = Math.max(l[1], z); else whole.push([a, z]) }
    const thick = Math.max(0.4, edge.thick), half = thick / 2
    for (const [a, z] of whole) out.push(solid(flat ? { x: a - half, y: at - half, width: z - a + thick, height: thick } : { x: at - half, y: a - half, width: thick, height: z - a + thick }, edge.color, part, column))
  }
  return out
}
const solid = (rect: Rect, color: string, part: number, column: number): Fresh<ShapeAnnotation> =>
  ({ type: 'shape', shape: 'rect', rect, strokeColor: 'transparent', fillColor: color, strokeWidth: 0, opacity: 1, fixed: true, flow: { part, column, y: rect.y, height: rect.height, at: rect.y } })

const dataUrl = ({ bytes, type }: Shot) => new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.onerror = () => fail(r.error); r.readAsDataURL(new Blob([bytes.buffer as ArrayBuffer], { type: `image/${type}` })) })

async function pageOf(page: PageLayout, shots: Map<Block, Shot>): Promise<MadePage> {
  const { width, height } = page, under: Made[] = [], pictures: Made[] = [], text: Made[] = [], pitch = Math.min(1.8, Math.max(1.1, page.habits.pitch))
  let cells = 0
  const say = async (s: Said) => {
    const deg = s.way === 'up' ? -90 : s.way === 'down' ? 90 : 0, at = (r: Rect): Rect => s.way === 'up' ? { x: r.y, y: height - r.x - r.width, width: r.height, height: r.width } : s.way === 'down' ? { x: width - r.y - r.height, y: r.x, width: r.height, height: r.width } : r
    const room = { x0: s.room.x, x1: s.room.x + s.room.width }
    for (const b of s.blocks) text.push(...await boxesOf(b, { room, part: 0, column: 0, on: { deg, at } }, 1.2, deg ? { width: height } : page as any))
  }
  const image = async (p: Picture, flow?: Flow, fixed = false) => {
    if (p.said) return say(p.said)
    const shot = shots.get(p)
    if (shot) (fixed ? under : pictures).push({ type: 'image', rect: p.rect, imageData: await dataUrl(shot), rotation: 0, opacity: 1, cornerRadius: 0, naturalRatio: p.rect.height / p.rect.width, flow, ...fixed ? { fixed } : {} })
  }
  const flowOf = (r: Rect, part: number, column: number): Flow => ({ part, column, y: r.y, height: r.height, at: r.y + Math.min(4, r.height / 2) })
  for (const p of page.backs) await image(p, undefined, p.beside === 'back')
  for (const [part, s] of page.sections.entries()) for (const [column, { room, blocks }] of s.columns.entries()) for (const b of blocks) {
    if (b.kind === 'picture') { await image(b, s.bare ? undefined : flowOf(b.rect, part, column), !!s.bare); continue }
    if (b.kind === 'para') {
      text.push(...await boxesOf(b, { room, part, column }, pitch, page))
      const rule = (y: number, e: Edge) => { const thick = Math.max(0.4, e.thick); under.push(solid({ x: room.x0, y: y - thick / 2, width: room.x1 - room.x0, height: thick }, e.color, part, column)) }
      if (b.over) rule(b.first - b.size * 0.8 - b.over.gap, b.over.edge)
      if (b.under) rule(b.last + b.size * 0.22 + b.under.gap, b.under.edge)
      continue
    }
    under.push(...linesIn(b, part, column))
    for (const c of b.cells) {
      const n = cells++, r = c.rect, low = Math.max(...c.blocks.map(p => p.last + p.size * 0.3), ...(c.pictures ?? []).map(p => p.rect.y + p.rect.height), r.y), cell = { n, end: r.y + r.height - Math.max(1.5, c.bottom?.thick ?? 0), free: Math.max(0, r.y + r.height - low - 1) }
      for (const p of c.blocks) text.push(...await boxesOf(p, { room: { x0: r.x + 2, x1: r.x + r.width - 2 }, part, column, cell }, 1.2, page))
      for (const p of c.pictures ?? []) await image(p, { ...flowOf(p.rect, part, column), cell })
      if (c.turned) await say(c.turned)
    }
  }
  // Colours lie under the lines around them
  under.sort((a, b) => 'imageData' in a !== 'imageData' in b ? ('imageData' in a ? -1 : 1) : 0)
  return { width, height, objects: [...under, ...pictures, ...text], bare: !text.length }
}

/** Every page of an open document as objects of the editor. */
export async function pagesOf(pdfDoc: any): Promise<MadePage[]> {
  const ops = OPS as unknown as Record<string, number>, pages: PageLayout[] = [], out: MadePage[] = []
  for (let n = 0; n < pdfDoc.numPages; n++) { const parts = await partsOf(pdfDoc, n, ops, 0, false, newCanvas), page = layoutOf(parts); takeTurned(page, parts); pages.push(page) }
  const items = pages.flatMap((p, page) => [...p.backs, ...p.sections.flatMap(s => s.columns.flatMap(c => c.blocks))].map(block => ({ block, page })))
  const shots = await shotsOf(pdfDoc, { flows: [{ items }], pages } as unknown as Written, ops, newCanvas, (canvas: HTMLCanvasElement, type) => new Promise((resolve, reject) => canvas.toBlob(b => b ? b.arrayBuffer().then(a => resolve(new Uint8Array(a)), reject) : reject(new Error('no picture')), `image/${type}`, 0.88)))
  for (const p of pages) out.push(await pageOf(p, shots))
  return out
}
