import type { FormField, Rect, TextBoxAnnotation } from '../store/types'
import { detectTextDirection } from '../utils/textUtils'
import { baseline, fontOf, layout, pictureOfText, widthOf } from '../edit/text'

/**
 * How an answer is set in its field. The screen and the file both take it from
 * here. Everything is measured in the field's own upright box.
 */
export interface Look { text: TextBoxAnnotation; /** From the top of the field to the box of text */ drop: number }

/** The field before it was turned with its page: the same middle, its own width and height. */
export function upright(f: FormField): Rect {
  const { x, y, width: w, height: h } = f.rect
  return (f.turn ?? 0) % 180 ? { x: x + (w - h) / 2, y: y + (h - w) / 2, width: h, height: w } : f.rect
}

const LINE = 1.2
const SMALLEST = 4

export function look(f: FormField, value = String(f.value ?? '')): Look {
  const box = upright(f), edge = f.edge?.width ?? 0, pad = 2 + edge, room = Math.max(4, box.width - pad * 2)
  const strong = /[A-Za-z֐-׿؀-ۿ]/.test(value)
  // A number goes to the side the form is read from, but is itself read from the left
  const direction = strong ? detectTextDirection(value) : value ? 'ltr' : f.rtl ? 'rtl' : 'ltr'
  // Cells are filled from the side the letters are read from
  const align = f.cells && !f.align ? strong && direction === 'rtl' ? 'right' : 'left' : f.align ?? (strong ? direction === 'rtl' ? 'right' : 'left' : f.rtl ? 'right' : 'left')
  const asked = f.font?.size || 0
  const text = {
    id: f.id, type: 'textbox', pageIndex: f.pageIndex, createdAt: 0, content: value, rect: { ...box, height: 0 }, padding: pad,
    fontFamily: f.font?.family ?? 'Arial', fontSize: asked || 12, fontWeight: 'normal', fontStyle: 'normal', textDecoration: 'none',
    color: f.font?.color ?? '#000000', align, direction, lineHeight: LINE,
  } as TextBoxAnnotation
  if (f.lines) {
    // As large as was asked for, and smaller once it does not fit
    while (text.fontSize > SMALLEST && layout(text).height > box.height) text.fontSize = Math.max(SMALLEST, text.fontSize - 0.5)
    return { text, drop: 0 }
  }
  const most = Math.max(SMALLEST, (box.height - edge * 2) / LINE)
  text.fontSize = Math.min(asked || 14, most)
  if (f.cells) text.fontSize = Math.min(text.fontSize, box.width / f.cells * 1.3)
  else {
    const w = widthOf(text, value)
    if (w > room) text.fontSize = Math.max(SMALLEST, text.fontSize * room / w)
  }
  return { text, drop: (box.height - text.fontSize * LINE) / 2 }
}

/** One letter to a cell; Hebrew fills them from the right. */
export function cells(f: FormField, value: string) {
  const box = upright(f), n = f.cells!, w = box.width / n, letters = [...value].slice(0, n), rtl = detectTextDirection(value) === 'rtl' && /[֐-׿؀-ۿ]/.test(value)
  const first = f.align === 'center' ? Math.floor((n - letters.length) / 2) : f.align === 'right' && !rtl ? n - letters.length : 0
  return letters.map((letter, i) => ({ letter, middle: w * ((rtl ? n - 1 - first - i : first + i) + 0.5) }))
}

/** The whole field with its answer in it, `scale` times its size. */
export function pictureOfAnswer(f: FormField, scale = 4): HTMLCanvasElement {
  const { text, drop } = look(f), box = upright(f)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(box.width * scale))
  canvas.height = Math.max(1, Math.round(box.height * scale))
  const c = canvas.getContext('2d')!
  c.scale(canvas.width / box.width, canvas.height / box.height)
  if (f.cells) {
    c.font = fontOf(text)
    c.fillStyle = text.color
    c.textAlign = 'center'
    for (const { letter, middle } of cells(f, text.content)) c.fillText(letter, middle, drop + baseline(text))
  } else {
    const height = layout(text).height, picture = pictureOfText({ ...text, rect: { ...box, height } }, scale)
    c.drawImage(picture, 0, f.lines ? 0 : (box.height - height) / 2, box.width, height)
  }
  return canvas
}
/** A tick, in a square of 24. */
export const TICK = 'M4.5 12.8 L9.8 18.2 L19.8 6.2'
