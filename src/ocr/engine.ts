import { createOCREngine } from 'tesseract-wasm'
import type { Picture } from '../scan/edges'
import { oneNumber, withPoints } from './points'
import type { Box, Raw } from './words'

export interface Reader {
  /** All the words of a page. It is best given without its drawn lines. */
  read(picture: Picture): Raw[]
  /** Single places of a page, each cut out and read by itself as one line. `by`: as if it were that much smaller */
  near(picture: Picture, boxes: Box[], by?: number): Array<{ text: string; sure: number }>
  /** The same for places with one letter or digit, which are not read when they stand alone. Each is written some times, close to each other, and read as one word */
  alone(picture: Picture, boxes: Box[]): Array<{ text: string; sure: number }>
}
/** What is left of the corner of a table is read as a quotation mark before a sum */
const sumOnly = (t: string) => t.replace(/^["“”'‘’](?=[\d,]+\.\d\d$)/, '')
/** One reading model, ready. */
export async function readerOf(kernel: ArrayBuffer, model: ArrayBuffer): Promise<Reader> {
  const engine = await createOCREngine({ wasmBinary: kernel })
  engine.loadModel(model)
  const words = (p: Picture) => {
    engine.loadImage(p as unknown as ImageData)
    try { return engine.getTextBoxes('word') } finally { engine.clearImage() }
  }
  const usual = engine.getVariable('tessedit_pageseg_mode')
  const asLines = (all: Picture[]) => {
    engine.setVariable('tessedit_pageseg_mode', '7')
    try {
      return all.map(p => {
        const all = words(p).filter(w => w.text.trim())
        return { text: all.map(w => w.text.trim()).join(' '), sure: all.length ? Math.min(...all.map(w => w.confidence)) : 0 }
      })
    } finally { engine.setVariable('tessedit_pageseg_mode', usual) }
  }
  /** Each is written some times, close to each other, and read as one word. What is there is what comes back again and again */
  const again = (p: Picture, boxes: Box[], tries: number[], by = 1) => {
    const out = boxes.map(() => ({ text: '', sure: 0 }))
    for (const times of tries) {
      const left = boxes.flatMap((_, i) => out[i].sure > .5 ? [] : [i])
      asLines(left.map(i => cut(p, boxes[i], times, by))).forEach(({ text: seen, sure }, i) => {
        // Three times 1 looks like an m
        const text = /^[m1]*1[m1]*$/.test(seen) ? seen.replace(/m/g, '111') : seen
        const all = [text, text.replace(/[\s.,]+$/, '')].find(t => t.length >= times && t.length % times === 0 && t.slice(0, t.length / times).repeat(times) === t), same = /^(\d)\1+[.,]?$/.exec(text)
        // Of a digit so often one or two are passed over
        const one = all?.slice(0, all.length / times) ?? (same && same[1].repeat(Math.max(1, Math.round(text.replace(/\D/g, '').length / times))))
        if (one && sure > out[left[i]].sure && (text === seen || one === '1')) out[left[i]] = { text: one, sure }
      })
    }
    return out
  }
  return {
    read: p => words(p).map(w => {
      const text = w.text.trim(), only = sumOnly(text), rect = only === text ? w.rect : { ...w.rect, left: Math.min(w.rect.right - 1, w.rect.left + (w.rect.bottom - w.rect.top) * .4) }
      return { ...w, rect, text: withPoints(p, { x0: rect.left, y0: rect.top, x1: rect.right, y1: rect.bottom }, only) }
    }),
    near: (p, boxes, by) => {
      const out = asLines(boxes.map(b => cut(p, b, 1, by))), none = by ? [] : out.flatMap((r, i) => !r.text && boxes[i].x1 - boxes[i].x0 < (boxes[i].y1 - boxes[i].y0) * 3 ? [i] : [])
      // A short word that stands alone is passed over as a digit is
      again(p, none.map(i => boxes[i]), [2, 3]).forEach((r, n) => { out[none[n]] = r })
      return out.map((r, i) => ({ ...r, text: withPoints(p, boxes[i], oneNumber(sumOnly(r.text))) }))
    },
    alone: (p, boxes) => {
      const out = again(p, boxes, [4, 3, 5]), none = out.flatMap((r, i) => r.sure > .5 ? [] : [i])
      // What is not read at one size may be read at another
      again(p, none.map(i => boxes[i]), [4, 3], .75).forEach((r, n) => { if (/^\d$/.test(r.text) && r.sure > out[none[n]].sure) out[none[n]] = r })
      return out
    },
  }
}

/** Large signs are read worse than small ones: the place again, as high as small print */
function smaller({ data, width: w, height: h }: Picture, b: Box, by: number): [Picture, Box] {
  const x0 = Math.max(0, Math.floor(b.x0 - 8 / by)), y0 = Math.max(0, Math.floor(b.y0 - 8 / by)), W = Math.max(1, Math.floor((Math.min(w, b.x1 + 8 / by) - x0) * by)), H = Math.max(1, Math.floor((Math.min(h, b.y1 + 8 / by) - y0) * by)), out = new Uint8ClampedArray(W * H * 4).fill(255)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const xa = x0 + Math.floor(x / by), xb = Math.max(xa + 1, x0 + Math.floor((x + 1) / by)), ya = y0 + Math.floor(y / by), yb = Math.max(ya + 1, y0 + Math.floor((y + 1) / by)), sum = [0, 0, 0]
    for (let v = ya; v < yb; v++) for (let u = xa; u < xb; u++) for (let c = 0; c < 3; c++) sum[c] += data[(v * w + u) * 4 + c]
    for (let c = 0; c < 3; c++) out[(y * W + x) * 4 + c] = sum[c] / (xb - xa) / (yb - ya)
  }
  return [{ data: out, width: W, height: H }, { x0: (b.x0 - x0) * by, x1: (b.x1 - x0) * by, y0: (b.y0 - y0) * by, y1: (b.y1 - y0) * by }]
}
/** A piece of the page on white, with room around it, once or some times */
function cut({ data, width: w, height: h }: Picture, b: Box, times = 1, by = 1): Picture {
  const high = b.y1 - b.y0, less = by * (high > 32 ? 26 / high : 1)
  if (less < 1) return cut(...smaller({ data, width: w, height: h }, b, less), times)
  const side = times > 1 ? 1 : 3, x0 = Math.max(0, Math.round(b.x0) - side), x1 = Math.min(w, Math.round(b.x1) + side), y0 = Math.max(0, Math.round(b.y0) - 4), y1 = Math.min(h, Math.round(b.y1) + 4)
  const room = Math.max(12, Math.round((y1 - y0) * .5)), W = (x1 - x0) * times + 2 * room, H = y1 - y0 + 2 * room, out = new Uint8ClampedArray(W * H * 4).fill(255)
  for (let n = 0; n < times; n++) for (let y = y0; y < y1; y++) out.set(data.subarray((y * w + x0) * 4, (y * w + x1) * 4), ((y - y0 + room) * W + room + n * (x1 - x0)) * 4)
  return { data: out, width: W, height: H }
}
