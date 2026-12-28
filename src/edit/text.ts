import type { AlignType, Point, Span, TextBoxAnnotation } from '../store/types'
import { detectTextDirection, ensureAnnotationFonts } from '../utils/textUtils'
import { standing } from './bidi'

/**
 * How a text box is set: which words go on which line, and how large it is.
 * The screen, the box being typed in and the file all take it from here, so
 * they cannot disagree.
 */
export type TextStyle = Pick<TextBoxAnnotation, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'textDecoration' | 'color' | 'align' | 'direction'
  | 'lineHeight' | 'letterSpacing' | 'backgroundColor' | 'padding' | 'borderColor' | 'borderWidth' | 'borderRadius' | 'opacity'>

/** Boxes saved before some of these existed keep the look they had. */
export function styleOf(a: TextStyle) {
  const padX = a.padding ?? 7
  return {
    lineHeight: a.fontSize * (a.lineHeight ?? 1.4),
    letterSpacing: a.letterSpacing ?? 0,
    background: a.backgroundColor && a.backgroundColor !== 'transparent' ? a.backgroundColor : null,
    padX, padY: Math.max(2, padX * 0.6),
    borderColor: a.borderColor ?? '#000000',
    borderWidth: a.borderWidth ?? 0,
    radius: a.borderRadius ?? 0,
    opacity: a.opacity ?? 1,
  }
}

export const fontOf = (a: Pick<TextStyle, 'fontStyle' | 'fontWeight' | 'fontSize' | 'fontFamily'>, size = a.fontSize) =>
  `${a.fontStyle === 'italic' ? 'italic ' : ''}${a.fontWeight === 'bold' ? 700 : 400} ${size}px '${a.fontFamily}', 'Heebo', sans-serif`

export const isRtl = (a: Pick<TextBoxAnnotation, 'direction' | 'content'>) =>
  (a.direction === 'auto' ? detectTextDirection(a.content) : a.direction) === 'rtl'
export const alignOf = (a: Pick<TextBoxAnnotation, 'align' | 'direction' | 'content'>): Exclude<AlignType, 'start'> =>
  a.align === 'start' ? (isRtl(a) ? 'right' : 'left') : a.align

let pen: CanvasRenderingContext2D | null = null
// Measured large, so that rounding does not decide where a line breaks
const BIG = 100
/** How wide a text is. `at`: where in the box it begins, for boxes with stretches that look different. */
function measurer(a: TextStyle & { spans?: Span[] }) {
  pen ??= document.createElement('canvas').getContext('2d')!
  const c = pen, k = a.fontSize / BIG, extra = a.letterSpacing ?? 0, plain = fontOf(a, BIG)
  c.font = plain
  if (!a.spans?.some(s => s.fontWeight || s.fontStyle)) return (s: string, _at?: number) => c.measureText(s).width * k + extra * s.length
  return (s: string, at = 0) => {
    const wide = piecesOf(a, s, at).reduce((n, p) => { c.font = fontOf(p.style, BIG); return n + c.measureText(p.text).width * k + extra * p.text.length }, 0)
    c.font = plain
    return wide
  }
}

export interface Piece { text: string; style: TextStyle; /** Behind its letters */ shade?: string }
/** A part of the text of a box, cut where it begins to look different. */
export function piecesOf(a: TextStyle & { spans?: Span[] }, text: string, at: number): Piece[] {
  const out: Piece[] = [], end = at + text.length
  let from = at
  const add = (to: number, s?: Span) => {
    if (to <= from) return
    const { from: _f, to: _t, backgroundColor: shade, ...look } = s ?? { from: 0, to: 0 }
    out.push({ text: text.slice(from - at, to - at), style: s ? { ...a, ...look } : a, shade })
    from = to
  }
  for (const s of a.spans ?? []) if (s.to > from && s.from < end) { add(Math.min(end, s.from)); add(Math.min(end, s.to), s) }
  add(end)
  return out
}

/** The stretches that look different, after the text was changed. What is written inside one of them looks like it. */
export function respan(spans: Span[], was: string, now: string): Span[] {
  let a = 0, z = 0
  while (a < was.length && a < now.length && was[a] === now[a]) a++
  while (z < was.length - a && z < now.length - a && was[was.length - 1 - z] === now[now.length - 1 - z]) z++
  const from = a, to = was.length - z, more = now.length - was.length
  const place = (n: number, end: boolean) => n < from || (n === from && !end) || (n === from && to === from && !end) ? n : n >= to ? n + more : end ? to + more : from
  return spans.map(s => ({ ...s, from: place(s.from, false), to: place(s.to, true) })).filter(s => s.to > s.from)
}

export const widthOf = (a: TextStyle, text: string) => measurer(a)(text)

/** Where the letters sit within a line, in the same units as the font size. */
export function baseline(a: TextStyle): number {
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = fontOf(a, BIG)
  const m = pen.measureText('אx'), k = a.fontSize / BIG
  const up = (m.fontBoundingBoxAscent || 100) * k, down = (m.fontBoundingBoxDescent || 25) * k
  return (styleOf(a).lineHeight - up - down) / 2 + up
}

export interface Line { text: string; width: number; /** Where in the text of the box it begins */ at: number; /** The paragraph goes on after it */ more: boolean }

export function wrap(a: TextStyle & { content: string; spans?: Span[] }, room: number): Line[] {
  const width = measurer(a), out: Line[] = []
  let at = 0
  const put = (text: string, more: boolean) => { out.push({ text, width: width(text.trimEnd(), at), at, more }); at += text.length }
  for (const para of a.content.split('\n')) {
    let line = ''
    // Words with the spaces after them; those may hang over the edge
    for (let word of para.match(/\S+\s*|\s+/g) ?? []) {
      if (line && width((line + word).trimEnd(), at) > room) { put(line, true); line = '' }
      // Longer than a whole line: it breaks anywhere
      while (!line && width(word.trimEnd(), at) > room && word.length > 1) {
        let n = 1
        while (n < word.length && width(word.slice(0, n + 1), at) <= room) n++
        put(word.slice(0, n), true)
        word = word.slice(n)
      }
      line += word
    }
    put(line, false)
    at++
  }
  return out
}

/** The lines of a box, and the height they need. */
export function layout(a: TextBoxAnnotation) {
  const s = styleOf(a)
  const room = a.autoWidth ? Infinity : Math.max(a.fontSize * 0.5, a.rect.width - s.padX * 2)
  const lines = wrap(a, room + 0.01)
  return { lines, height: lines.length * s.lineHeight + s.padY * 2 }
}

/**
 * The box with the size its text calls for. One that grows with its text does so
 * away from the side it is aligned to, and starts wrapping at the page's edge.
 */
export function settled(a: TextBoxAnnotation, page: { width: number }): TextBoxAnnotation {
  const s = styleOf(a)
  let { x, y, width } = a.rect, next = a
  if (a.autoWidth) {
    const align = alignOf(a)
    const need = Math.max(a.fontSize * 0.6, ...wrap(a, Infinity).map(l => l.width)) + s.padX * 2 + 0.5
    const right = x + width, middle = x + width / 2
    const free = align === 'right' ? right : align === 'center' ? 2 * Math.min(middle, page.width - middle) : page.width - x
    if (need > free && free > a.fontSize * 4) { width = free; next = { ...a, autoWidth: false } } else width = need
    x = align === 'right' ? right - width : align === 'center' ? middle - width / 2 : x
  }
  const height = Math.max(layout({ ...next, rect: { x, y, width, height: 0 } }).height, a.minHeight ?? 0)
  return { ...next, rect: { x, y, width, height } }
}

/** The box as two, the lines that go in this height and the others. Null: a line would be left alone. */
export function parted(a: TextBoxAnnotation, height: number): [TextBoxAnnotation, TextBoxAnnotation] | null {
  const { padY, lineHeight } = styleOf(a), { lines } = layout(a), n = Math.min(Math.floor((height - padY * 2) / lineHeight), lines.length - 2)
  if (n < 2 || a.rotation) return null
  const half = (from: number, to: number) => settled({
    ...a, minHeight: undefined, direction: isRtl(a) ? 'rtl' : 'ltr', content: a.content.slice(from, to).trimEnd(),
    spans: a.spans?.map(s => ({ ...s, from: Math.max(s.from, from) - from, to: Math.min(s.to, to) - from })).filter(s => s.to > s.from),
  }, { width: a.rect.x + a.rect.width })
  return [half(0, lines[n].at), half(lines[n].at, a.content.length)]
}

/** Which letter is nearest to a point of the box (in the box's own frame). */
export function caretAt(a: TextBoxAnnotation, p: Point): number {
  const s = styleOf(a), { lines } = layout(a), width = measurer(a), rtl = isRtl(a), align = alignOf(a)
  const row = Math.max(0, Math.min(lines.length - 1, Math.floor((p.y - s.padY) / s.lineHeight)))
  const line = lines[row], w = line.width, W = a.rect.width
  const left = align === 'center' ? (W - w) / 2 : align === 'right' || (align === 'justify' && rtl) ? W - s.padX - w : s.padX
  const along = rtl ? left + w - p.x : p.x - left
  let best = 0, gap = Infinity
  for (let i = 0; i <= line.text.length; i++) {
    const d = Math.abs(width(line.text.slice(0, i), line.at) - along)
    if (d < gap) { gap = d; best = i }
  }
  return line.at + (line.more ? Math.min(best, line.text.trimEnd().length) : best)
}

// ── Fonts arrive late. What was measured before that is measured again ──────
let version = 0
const listeners = new Set<() => void>()
export const onFonts = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const fontsVersion = () => version
document.fonts?.addEventListener('loadingdone', () => { version++; listeners.forEach(f => f()) })

const asked = new Set<string>()
/** Asks for the font of a text; resolves once it can be drawn. */
export function needFont(a: TextStyle & { spans?: Span[] }): Promise<unknown> {
  if (a.spans) return Promise.all([needFont({ ...a, spans: undefined }), ...a.spans.filter(s => s.fontWeight || s.fontStyle).map(({ fontWeight = a.fontWeight, fontStyle = a.fontStyle }) => needFont({ ...a, spans: undefined, fontWeight, fontStyle } as TextStyle))])
  const font = fontOf(a, 20)
  const known = a.fontFamily === 'Heebo' ? Promise.resolve() : ensureAnnotationFonts()
  if (!document.fonts) return Promise.resolve()
  const load = () => known.then(() => Promise.all(['אבג', 'abc'].map(s => document.fonts.load(font, s)))).catch(() => {})
  if (!asked.has(font)) { asked.add(font); return load() }
  return known.then(() => ['אבג', 'abc'].every(s => document.fonts.check(font, s)) ? undefined : load())
}

export interface Placed extends Piece { /** Where in the text of the box it begins */ at: number; rtl: boolean; x: number; /** Where its letters stand */ y: number; width: number; /** Added to each space, to fill the line */ more: number }
/** Every stretch of a box that is written at once, and its place in the box, from left to right. `apart`: cut also where the way of reading changes, and not only the looks. */
export function setting(a: TextBoxAnnotation, apart = false): Placed[] {
  const s = styleOf(a), { lines } = layout(a), W = a.rect.width, rtl = isRtl(a), align = alignOf(a), sits = baseline(a), measure = measurer(a)
  return lines.flatMap((line, i) => {
    const text = line.text.trimEnd()
    if (!text) return []
    const y = s.padY + i * s.lineHeight + sits, gaps = text.split(' ').length - 1
    const spread = align === 'justify' && line.more && gaps ? Math.max(0, W - s.padX * 2 - line.width) : 0, more = gaps ? spread / gaps : 0, w = line.width + spread
    const x = align === 'center' ? (W - w) / 2 : align === 'right' || (align === 'justify' && rtl) ? W - s.padX - w : s.padX
    const looks = piecesOf(a, text, line.at)
    if (looks.length === 1 && !apart) return [{ ...looks[0], at: line.at, rtl, x, y, width: w, more }]
    // English inside Hebrew goes from left to right, also when only a part of it is bold
    let left = x
    return standing(text, rtl).flatMap(run => {
      const own = piecesOf(a, run.text, line.at + run.from).map((p, k, all): Placed => {
        const from = line.at + run.from + all.slice(0, k).reduce((n, q) => n + q.text.length, 0)
        return { ...p, at: from, rtl: run.rtl, x: 0, y, width: measure(p.text, from) + more * (p.text.split(' ').length - 1), more }
      })
      return run.rtl ? own.reverse() : own
    }).map(p => { p.x = left; left += p.width; return p })
  })
}

/** How far the picture of a box goes beyond it: the border is drawn half outside, and so is the edge of a letter now and then. */
export const beyond = (a: TextBoxAnnotation) => (a.borderWidth || 0) / 2 + a.fontSize * 0.15

/** Draws the box at its own angle zero, into a picture `scale` times its size. */
export function pictureOfText(a: TextBoxAnnotation, scale = 4, room = (a.borderWidth || 0) / 2): HTMLCanvasElement {
  const s = styleOf(a), { lines } = layout(a), { width: W, height: H } = a.rect
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil((W + room * 2) * scale))
  canvas.height = Math.max(1, Math.ceil((H + room * 2) * scale))
  const c = canvas.getContext('2d')!
  c.scale(canvas.width / (W + room * 2), canvas.height / (H + room * 2))
  c.translate(room, room)
  if (s.background || s.borderWidth) {
    c.beginPath()
    c.roundRect(0, 0, W, H, Math.min(s.radius, W / 2, H / 2))
    if (s.background) { c.fillStyle = s.background; c.fill() }
    if (s.borderWidth) { c.strokeStyle = s.borderColor; c.lineWidth = s.borderWidth; c.stroke() }
  }
  c.textBaseline = 'alphabetic'
  c.letterSpacing = `${s.letterSpacing}px`
  for (const p of setting(a)) {
    if (p.shade) { c.fillStyle = p.shade; c.fillRect(p.x, p.y - a.fontSize * 0.86, p.width, a.fontSize * 1.12) }
    c.font = fontOf(p.style)
    c.fillStyle = p.style.color
    c.direction = p.rtl ? 'rtl' : 'ltr'
    c.wordSpacing = `${p.more}px`
    c.textAlign = p.rtl ? 'right' : 'left'
    c.fillText(p.text, p.rtl ? p.x + p.width : p.x, p.y)
    const thick = Math.max(0.6, a.fontSize * 0.055)
    if (p.style.textDecoration.includes('underline')) c.fillRect(p.x, p.y + a.fontSize * 0.12, p.width, thick)
    if (p.style.textDecoration.includes('line-through')) c.fillRect(p.x, p.y - a.fontSize * 0.28, p.width, thick)
  }
  return canvas
}

