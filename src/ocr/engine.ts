import { createOCREngine } from 'tesseract-wasm'
import type { Picture } from '../scan/edges'
import type { Box, Raw } from './words'

export interface Reader {
  /** All the words of a page. It is best given without its drawn lines. */
  read(picture: Picture): Raw[]
  /** Single places of a page, each cut out and read by itself as one line */
  near(picture: Picture, boxes: Box[]): Array<{ text: string; sure: number }>
}
/** One reading model, ready. */
export async function readerOf(kernel: ArrayBuffer, model: ArrayBuffer): Promise<Reader> {
  const engine = await createOCREngine({ wasmBinary: kernel })
  engine.loadModel(model)
  const words = (p: Picture) => {
    engine.loadImage(p as unknown as ImageData)
    try { return engine.getTextBoxes('word') } finally { engine.clearImage() }
  }
  const usual = engine.getVariable('tessedit_pageseg_mode')
  return {
    read: words,
    near(p, boxes) {
      engine.setVariable('tessedit_pageseg_mode', '7')
      try {
        return boxes.map(b => {
          const all = words(cut(p, b)).filter(w => w.text.trim())
          return { text: all.map(w => w.text.trim()).join(' '), sure: all.length ? Math.min(...all.map(w => w.confidence)) : 0 }
        })
      } finally { engine.setVariable('tessedit_pageseg_mode', usual) }
    },
  }
}

/** A piece of the page on white, with room around it */
function cut({ data, width: w, height: h }: Picture, b: Box): Picture {
  const x0 = Math.max(0, Math.round(b.x0) - 3), x1 = Math.min(w, Math.round(b.x1) + 3), y0 = Math.max(0, Math.round(b.y0) - 4), y1 = Math.min(h, Math.round(b.y1) + 4)
  const room = Math.max(12, Math.round((y1 - y0) * .5)), W = x1 - x0 + 2 * room, H = y1 - y0 + 2 * room, out = new Uint8ClampedArray(W * H * 4).fill(255)
  for (let y = y0; y < y1; y++) out.set(data.subarray((y * w + x0) * 4, (y * w + x1) * 4), ((y - y0 + room) * W + room) * 4)
  return { data: out, width: W, height: H }
}
