import kernel from '../../node_modules/tesseract-wasm/dist/tesseract-core.wasm?url'
import hebrew from './heb.model?url'
import latin from './eng.model?url'
import { hire, whole } from '../utils/hire'
import { dictionaryOf } from './dictionary'
import type { Ask } from './read.worker'
import { makesSense, orNothing, sureWords } from './quality'
import { together, type Box, type Line, type Raw, type Word } from './words'

type Question = Ask extends infer A ? A extends { id: number } ? Omit<A, 'id'> : never : never
const reads = (model: string) => hire<Question>(() => new Worker(new URL('./read.worker.ts', import.meta.url), { type: 'module' }), () => ({ type: 'begin', kernel: whole(kernel), model: whole(model) } satisfies Ask))
const he = reads(hebrew), la = reads(latin)
let known: Promise<(word: string) => boolean> | null = null
const words = () => known ??= fetch(hebrew).then(r => r.arrayBuffer()).then(dictionaryOf)

export const openReader = () => { he.begin(); la.begin() }
export const closeReader = () => { he.leave(); la.leave() }

/** How large to draw a page of `width` by `height` points to read it: small print needs its dots, and more of them only take time */
export const scaleFor = (width: number, height: number) => { const long = Math.max(width, height); return Math.min(long < 600 ? 4 : 3, 4600 / long, Math.sqrt(16e6 / (width * height))) }

/** The words of a picture, line by line as they are read. Places are in parts of it. Nothing leaves the device. */
export async function readPicture(picture: ImageBitmap): Promise<Line[]> {
  const { width, height } = picture
  const ask = { type: 'read', picture } as const, first = he.ask<{ words: Raw[] }>(ask), second = la.ask<{ words: Raw[] }>(ask, [picture])
  const [h, l, dictionary] = await Promise.all([first, second, words()])
  const lines = await together(h.words, l.words, dictionary, async (boxes: Box[], by?: number) => boxes.length ? (await la.ask<{ near: Array<{ text: string; sure: number }> }>({ type: 'near', boxes, by })).near : [], {
    missed: async boxes => (await la.ask<{ missed: Word[] }>({ type: 'missed', boxes })).missed,
    hebrew: async (boxes, by) => (await he.ask<{ near: Array<{ text: string; sure: number }> }>({ type: 'near', boxes, by })).near,
  })
  for (const { words } of lines) for (const w of words) { w.x0 /= width; w.x1 /= width; w.y0 /= height; w.y1 /= height }
  return lines
}

async function turned(from: ImageBitmap, deg: number, scale: number): Promise<ImageBitmap> {
  const w = Math.round(from.width * scale), h = Math.round(from.height * scale), side = deg % 180 !== 0, c = new OffscreenCanvas(side ? h : w, side ? w : h).getContext('2d')!
  c.imageSmoothingQuality = 'high'
  c.translate(c.canvas.width / 2, c.canvas.height / 2)
  c.rotate(deg * Math.PI / 180)
  c.drawImage(from, -w / 2, -h / 2, w, h)
  return c.canvas.transferToImageBitmap()
}
/** The same for a page that may lie on its side or on its head. `turn` is how it has to be turned to be read. */
export async function readAnyWay(picture: ImageBitmap): Promise<{ lines: Line[]; turn: number }> {
  const again = await createImageBitmap(picture)
  try {
    const lines = await readPicture(picture)
    if (makesSense(lines)) return { lines, turn: 0 }
    let best = sureWords(lines) * 2 + 2, turn = 0
    for (const t of [90, 270, 180]) {
      const found = await readPicture(await turned(again, t, .6)), sure = sureWords(found)
      if (sure > best) { best = sure; turn = t }
      if (sure > 8 && makesSense(found)) break
    }
    return { lines: orNothing(turn ? await readPicture(await turned(again, turn, 1)) : lines), turn }
  } finally { again.close() }
}
