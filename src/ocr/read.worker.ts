import type { Picture } from '../scan/edges'
import { readerOf, type Reader } from './engine'
import { dotsOf, evened } from './ground'
import { withoutRules } from './rules'
import { alsoRead } from './missed'
import type { Box, Raw, Word } from './words'

/** One reading model, away from the screen. Two of these read each page, one for each language. */
export type Ask =
  | { type: 'begin'; kernel: string; model: string }
  | { type: 'read'; id: number; picture: ImageBitmap }
  /** Some places of the last picture again, from near. `by`: made that much smaller first */
  | { type: 'near'; id: number; boxes: Box[]; by?: number }
  /** What nobody read of the last picture. `boxes`: what was read */
  | { type: 'missed'; id: number; boxes: Box[] }
export type Tell = { id: number; words: Raw[] } | { id: number; near: Array<{ text: string; sure: number }> } | { id: number; missed: Word[] } | { id: number; error: string }

let reader: Promise<Reader>, last: Picture | null = null

function open(from: ImageBitmap): Picture {
  const { width, height } = from, c = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  c.drawImage(from, 0, 0)
  from.close()
  return withoutRules(evened(c.getImageData(0, 0, width, height), dotsOf({ width, height }))).picture
}
async function answer(m: Exclude<Ask, { type: 'begin' }>): Promise<Tell> {
  const r = await reader
  if (m.type === 'near') return { id: m.id, near: last ? r.near(last, m.boxes, m.by) : m.boxes.map(() => ({ text: '', sure: 0 })) }
  if (m.type === 'missed') return { id: m.id, missed: last ? alsoRead(r, last, m.boxes) : [] }
  last = null
  last = open(m.picture)
  return { id: m.id, words: r.read(last) }
}
let before: Promise<unknown> = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<Ask>) => {
  if (data.type === 'begin') {
    const get = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer() }
    reader = Promise.all([get(data.kernel), get(data.model)]).then(([k, m]) => readerOf(k, m))
    reader.catch(() => {})
    return
  }
  before = before.then(() => answer(data)).catch(e => ({ id: data.id, error: String(e?.message ?? e) })).then(t => self.postMessage(t))
}
