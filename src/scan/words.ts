import { closeReader, readPicture } from '../ocr/reader'
import { orNothing } from '../ocr/quality'
import type { Line } from '../ocr/words'
import { usePages } from './pages'
import type { Made } from './scan.worker'

const read = new WeakMap<Made, Promise<Line[]>>()
let last: Promise<unknown> = Promise.resolve(), held: Promise<unknown> = Promise.resolve()
/** No other page is begun until what is given back is called: the camera needs the whole phone. */
export function hold(): () => void {
  let over = () => {}
  const wait = new Promise<void>(done => { over = done })
  held = Promise.all([held, wait])
  return over
}

/** What is written on a page that was made. One at a time, and only once. A page that cannot be read has no words, and nor has one that was made anew before its turn came. */
export function wordsOf(made: Made): Promise<Line[]> {
  const had = read.get(made)
  if (had) return had
  const mine = last.then(async () => {
    await held
    if (!usePages.getState().shots.some(s => s.made === made)) { read.delete(made); return [] }
    try { return orNothing(await readPicture(await createImageBitmap(made.picture))) } catch (e) { console.error(e); return [] }
  })
  read.set(made, mine)
  last = mine
  return mine
}
export const doneReading = closeReader
