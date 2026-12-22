import type { AlignType, Point, TextBoxAnnotation } from '../store/types'
import { detectTextDirection, ensureAnnotationFonts } from '../utils/textUtils'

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
function measurer(a: TextStyle) {
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = fontOf(a, BIG)
  const c = pen, k = a.fontSize / BIG, extra = a.letterSpacing ?? 0
  return (s: string) => c.measureText(s).width * k + extra * s.length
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

export interface Line { text: string; width: number; /** The paragraph goes on after it */ more: boolean }

export function wrap(a: TextStyle & { content: string }, room: number): Line[] {
  const width = measurer(a), out: Line[] = []
  for (const para of a.content.split('\n')) {
    let line = ''
    // Words with the spaces after them; those may hang over the edge
    for (let word of para.match(/\S+\s*|\s+/g) ?? []) {
      if (line && width((line + word).trimEnd()) > room) { out.push({ text: line, width: width(line.trimEnd()), more: true }); line = '' }
      // Longer than a whole line: it breaks anywhere
      while (!line && width(word.trimEnd()) > room && word.length > 1) {
        let n = 1
        while (n < word.length && width(word.slice(0, n + 1)) <= room) n++
        out.push({ text: word.slice(0, n), width: width(word.slice(0, n)), more: true })
        word = word.slice(n)
      }
      line += word
    }
    out.push({ text: line, width: width(line.trimEnd()), more: false })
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

/** Which letter is nearest to a point of the box (in the box's own frame). */
export function caretAt(a: TextBoxAnnotation, p: Point): number {
  const s = styleOf(a), { lines } = layout(a), width = measurer(a), rtl = isRtl(a), align = alignOf(a)
  const row = Math.max(0, Math.min(lines.length - 1, Math.floor((p.y - s.padY) / s.lineHeight)))
  let from = 0
  for (let i = 0; i < row; i++) from += lines[i].text.length + (lines[i].more ? 0 : 1)
  const line = lines[row], w = line.width, W = a.rect.width
  const left = align === 'center' ? (W - w) / 2 : align === 'right' || (align === 'justify' && rtl) ? W - s.padX - w : s.padX
  const along = rtl ? left + w - p.x : p.x - left
  let best = 0, gap = Infinity
  for (let i = 0; i <= line.text.length; i++) {
    const d = Math.abs(width(line.text.slice(0, i)) - along)
    if (d < gap) { gap = d; best = i }
  }
  return from + (line.more ? Math.min(best, line.text.trimEnd().length) : best)
}

// ── Fonts arrive late. What was measured before that is measured again ──────
let version = 0
const listeners = new Set<() => void>()
export const onFonts = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export const fontsVersion = () => version
document.fonts?.addEventListener('loadingdone', () => { version++; listeners.forEach(f => f()) })

const asked = new Set<string>()
/** Asks for the font of a text; resolves once it can be drawn. */
export function needFont(a: TextStyle): Promise<unknown> {
  const font = fontOf(a, 20)
  if (a.fontFamily !== 'Heebo') ensureAnnotationFonts()
  if (!document.fonts) return Promise.resolve()
  const load = () => Promise.all([document.fonts.load(font, 'אבג'), document.fonts.load(font, 'abc')]).catch(() => {})
  if (!asked.has(font)) { asked.add(font); return load() }
  return document.fonts.check(font, 'אבג') ? Promise.resolve() : load()
}

/** Draws the box at its own angle zero, into a picture `scale` times its size. */
export function pictureOfText(a: TextBoxAnnotation, scale = 4): HTMLCanvasElement {
  const s = styleOf(a), { lines } = layout(a), { width: W, height: H } = a.rect
  // The border is drawn half outside
  const room = s.borderWidth / 2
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
  const rtl = isRtl(a), align = alignOf(a), sits = baseline(a)
  c.font = fontOf(a)
  c.fillStyle = a.color
  c.direction = rtl ? 'rtl' : 'ltr'
  c.letterSpacing = `${s.letterSpacing}px`
  c.textBaseline = 'alphabetic'
  lines.forEach((line, i) => {
    const text = line.text.trimEnd()
    if (!text) return
    const y = s.padY + i * s.lineHeight + sits
    const spread = align === 'justify' && line.more ? W - s.padX * 2 - line.width : 0
    const gaps = text.split(' ').length - 1
    c.wordSpacing = spread > 0 && gaps ? `${spread / gaps}px` : '0px'
    const w = line.width + (gaps ? spread : 0)
    const x = align === 'center' ? (W - w) / 2 : align === 'right' || (align === 'justify' && rtl) ? W - s.padX - w : s.padX
    c.textAlign = rtl ? 'right' : 'left'
    c.fillText(text, rtl ? x + w : x, y)
    if (a.textDecoration === 'underline') c.fillRect(x, y + a.fontSize * 0.12, w, Math.max(0.6, a.fontSize * 0.055))
  })
  return canvas
}

