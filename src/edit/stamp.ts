import type { StampAnnotation } from '../store/types'

/** A rubber stamp: its words in a frame that fits them. */
const font = (size: number) => `800 ${size}px 'Heebo', sans-serif`
let pen: CanvasRenderingContext2D | null = null

export function stampSize(text: string, fontSize: number) {
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = font(100)
  return { width: Math.round(pen.measureText(text || ' ').width * fontSize / 100 + fontSize * 1.3), height: Math.round(fontSize * 1.75) }
}
/** Sizes that go with the lettering, for the screen and the file. */
export const stampLines = (fontSize: number) => ({ outer: fontSize * 0.11, inner: fontSize * 0.045, gap: fontSize * 0.13, radius: fontSize * 0.28 })
export const STAMP_OPACITY = 0.88

export function pictureOfStamp(a: StampAnnotation, scale = 4): HTMLCanvasElement {
  const { width: w, height: h } = a.rect, s = stampLines(a.fontSize)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w * scale)
  canvas.height = Math.ceil(h * scale)
  const c = canvas.getContext('2d')!
  c.scale(canvas.width / w, canvas.height / h)
  c.strokeStyle = c.fillStyle = a.color
  for (const [inset, line, r] of [[s.outer / 2, s.outer, s.radius], [s.outer + s.gap + s.inner / 2, s.inner, s.radius * 0.5]]) {
    c.lineWidth = line
    c.beginPath()
    c.roundRect(inset, inset, w - inset * 2, h - inset * 2, r)
    c.stroke()
  }
  c.font = font(a.fontSize)
  c.textAlign = 'center'
  c.textBaseline = 'alphabetic'
  c.direction = a.isHebrew ? 'rtl' : 'ltr'
  // The middle of the letters, not of the line
  const m = c.measureText(a.isHebrew ? 'ר' : 'H')
  c.fillText(a.text, w / 2, h / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2, w - (s.outer + s.gap + s.inner) * 2)
  return canvas
}
