import * as pdfjsLib from 'pdfjs-dist'
import { renderThumbnail } from '../render/pages'
import { sourceOptions } from '../render/source'
import { openStore, run } from '../utils/sessions'
import { partOf, wholeFile, type DeviceFile } from './device'

/**
 * What the first page of a file on the device looks like. Only the parts of the
 * file that the page needs are read, one file at a time, and the picture is
 * kept, so that a list of a thousand files is drawn once.
 */
export interface Look { src: string; locked?: boolean }
interface Kept extends Look { id: string; at: number }

const WIDTH = 240, WHOLE = 1024 * 1024, PART = 256 * 1024
const MOST = 1500
const store = openStore('hebrew-pdf-editor-looks', 1, 'looks')
const known = new Map<string, Look>()
const keyOf = (f: DeviceFile) => [f.folder, f.name, f.size, f.modified].join('|')

/** The picture, if it is at hand already. */
export const lookNow = (f: DeviceFile) => known.get(keyOf(f))

/** Null when called off. */
export async function lookAt(f: DeviceFile, signal: AbortSignal): Promise<Look | null> {
  const key = keyOf(f)
  const kept = known.get(key) ?? await run<Kept | undefined>(store, 'looks', 'readonly', s => s.get(key)).catch(() => undefined)
  if (kept) { known.set(key, kept); return kept }
  // One left in the cloud is not brought down for a picture
  if (f.away) return { src: '' }
  return inLine(async () => {
    if (signal.aborted) return null
    const look = known.get(key) ?? await draw(f, signal)
    if (!look) return null
    known.set(key, look)
    // What failed may work the next time
    if (look.src || look.locked) keep({ id: key, at: Date.now(), ...look }).catch(console.warn)
    return look
  })
}

let line: Promise<unknown> = Promise.resolve()
function inLine<T>(job: () => Promise<T>): Promise<T> {
  const mine = line.then(job)
  line = mine.catch(() => {})
  return mine
}

let parser: pdfjsLib.PDFWorker | null = null

async function draw(f: DeviceFile, signal: AbortSignal): Promise<Look | null> {
  parser ??= new pdfjsLib.PDFWorker()
  const source = { ...sourceOptions(), worker: parser, disableAutoFetch: true, disableStream: true, verbosity: 0 }
  let task: pdfjsLib.PDFDocumentLoadingTask | undefined, locked = false, late = false
  // A document that is destroyed while it loads never says so, and those behind it would wait for ever
  let stop = () => {}
  const stopped = new Promise<never>((_, no) => { stop = () => { no(new Error('stopped')); task?.destroy().catch(() => {}) } })
  stopped.catch(() => {})
  signal.addEventListener('abort', stop)
  // A damaged file may keep the parser busy for ever
  const clock = setTimeout(() => { late = true; stop() }, 10_000)
  try {
    if (f.size <= WHOLE) task = pdfjsLib.getDocument({ ...source, data: new Uint8Array(await Promise.race([wholeFile(f), stopped])) })
    else {
      const range = new pdfjsLib.PDFDataRangeTransport(f.size, null)
      range.requestDataRange = (from, to) => { partOf(f, from, to).then(b => range.onDataRange(from, new Uint8Array(b)), stop) }
      task = pdfjsLib.getDocument({ ...source, range, rangeChunkSize: PART })
    }
    if (signal.aborted) return null
    task.onPassword = () => { locked = true; stop() }
    const canvas = document.createElement('canvas')
    canvas.width = 0
    await Promise.race([task.promise.then(doc => renderThumbnail(doc, 0, canvas, WIDTH, 0, signal)), stopped])
    if (signal.aborted) return null
    return { src: canvas.width ? canvas.toDataURL('image/jpeg', 0.75) : '' }
  } catch (e) {
    if (signal.aborted) return null
    if (!locked) console.warn(`no picture of ${f.name}`, e)
    return { src: '', locked }
  } finally {
    clearTimeout(clock)
    signal.removeEventListener('abort', stop)
    if (late) { parser?.destroy(); parser = null }
    task?.destroy().catch(() => {})
  }
}

let saved = 0
async function keep(look: Kept) {
  await run(store, 'looks', 'readwrite', s => s.put(look))
  if (saved++ % 100) return
  // Those of files that are long gone make room
  const all = await run<Kept[]>(store, 'looks', 'readonly', s => s.getAll())
  if (all.length <= MOST) return
  for (const { id } of all.sort((a, b) => a.at - b.at).slice(0, all.length - MOST + 200)) await run(store, 'looks', 'readwrite', s => s.delete(id))
}
