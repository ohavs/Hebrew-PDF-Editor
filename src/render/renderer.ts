import { usePDFStore } from '../store'
import { newest } from '../edit/pageText'
import type { Blank } from './blank'
import type { Font, FromWorker, Size, ToWorker } from './render.worker'

/**
 * The interface's side of render.worker.ts: one queue of pages to draw, the
 * most wanted first. Whoever cannot be served here (an old browser, a page with
 * unusual effects) is told so, and draws on the main thread instead.
 */
interface Job { id: number; doc: number; page: number; scale: number; rotation: number; rank: number; blank?: Blank; onPart?: (b: ImageBitmap) => void; bumped?: boolean; done: (r: Drawn) => void }
export type Drawn = ImageBitmap | 'cancelled' | 'cannot'

let worker: Worker | null | undefined
let nextId = 1
let ready: { doc: number; ok: Promise<boolean>; settle: (ok: boolean) => void } | null = null
const docs = new WeakMap<object, number>()
const queue: Job[] = []
let running: Job | null = null

const send = (m: ToWorker, transfer: Transferable[] = []) => worker!.postMessage(m, transfer)

function start(): Worker | null {
  if (worker !== undefined) return worker
  if (typeof OffscreenCanvas === 'undefined') return worker = null
  try {
    worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => receive(data)
    worker.onerror = e => {
      // Out of memory, or a browser without nested workers. What waits here is
      // drawn the ordinary way; the next document gets a new worker.
      console.warn('render worker stopped', e.message)
      worker!.terminate()
      worker = undefined
      ready?.settle(false)
      ready = null
      for (const j of [running, ...queue.splice(0)]) j?.done('cannot')
      running = null
    }
  } catch { worker = null }
  return worker
}

function receive(m: FromWorker) {
  if (m.type === 'opened' || m.type === 'failed') { if (ready?.doc === m.doc) ready.settle(m.type === 'opened') }
  else if (m.type === 'font') { asked.get(m.ask)?.(m.font); asked.delete(m.ask) }
  else if (m.type === 'sizes') { if (ready?.doc === m.doc) { sizes.push(...m.sizes); applySizes(m.from) } }
  else {
    const job = running
    if (job?.id !== m.job) { if (m.type !== 'gone') m.bitmap.close(); return }
    if (m.type === 'part') { job.onPart ? job.onPart(m.bitmap) : m.bitmap.close(); return }
    running = null
    // Put aside for something more urgent: it goes back in line
    if (m.type === 'gone' && job.bumped) { job.bumped = false; queue.push(job) }
    else job.done(m.type === 'gone' ? m.why : m.bitmap)
    pump()
  }
}

// The sizes may arrive before the document itself is on screen
let sizes: Size[] = []
/** Gives the pages their true sizes, as far as they are known. */
export function applySizes(from = 0) {
  const { pdfDoc, setPageSizes } = usePDFStore.getState()
  if (pdfDoc && ready?.doc === docs.get(pdfDoc)) setPageSizes(from, sizes.slice(from))
}

/** Hands the file to the worker. Call `belongs` once pdf.js has opened it here too. */
export function openForDrawing(data: ArrayBuffer, password?: string): number {
  const id = nextId++
  sizes = []
  if (!start()) return id
  let settle!: (ok: boolean) => void
  const ok = new Promise<boolean>(r => { settle = r })
  ready?.settle(false)
  ready = { doc: id, ok, settle }
  send({ type: 'open', doc: id, data, password, base: new URL(import.meta.env.BASE_URL || '/', location.href).href }, [data])
  return id
}

/** False once another document was handed over after it. */
export const atHand = (id: number) => !worker || ready?.doc === id
export const belongs = (pdfDoc: object, id: number) => { docs.set(pdfDoc, id) }

function pump() {
  if (!queue.length) return
  queue.sort((a, b) => a.rank - b.rank || a.id - b.id)
  if (running) {
    // What the reader looks at does not wait for a page further on
    if (queue[0].rank === 0 && running.rank > 0 && !running.bumped) { running.bumped = true; send({ type: 'cancel', job: running.id }) }
    return
  }
  running = queue.shift()!
  const { id, doc, page, scale, rotation, blank, onPart } = running
  send({ type: 'draw', job: id, doc, page, scale, rotation, blank, parts: !!onPart })
}

/**
 * Draws a page. `rank` 0 is what is being looked at; larger can wait.
 * 'cannot' means: draw it on this thread.
 */
export function drawPage(pdfDoc: object, page: number, scale: number, rotation: number, rank: number, signal: AbortSignal, onPart?: (b: ImageBitmap) => void, blank?: Blank): Promise<Drawn> {
  const doc = docs.get(pdfDoc)
  if (doc === undefined || ready?.doc !== doc || !worker) return Promise.resolve('cannot')
  return ready.ok.then(ok => {
    if (signal.aborted) return 'cancelled'
    if (!ok || !worker || ready?.doc !== doc) return 'cannot'
    return new Promise<Drawn>(done => {
      const job: Job = { id: nextId++, doc, page, scale, rotation, rank, blank, onPart, done }
      queue.push(job)
      signal.addEventListener('abort', () => {
        const at = queue.indexOf(job)
        if (at >= 0) { queue.splice(at, 1); done('cancelled') } else if (running === job && worker) { job.bumped = false; send({ type: 'cancel', job: job.id }) }
      }, { once: true })
      pump()
    })
  })
}

const asked = new Map<number, (f: Font | null) => void>()
/** What a piece of the page's text is set in, or null when no one can tell. */
export function fontAt(pdfDoc: object, page: number, index: number): Promise<Font | null> {
  const doc = docs.get(pdfDoc)
  if (doc === undefined || ready?.doc !== doc || !worker) return Promise.resolve(null)
  const ask = nextId++
  send({ type: 'font', ask, doc, page, index })
  return new Promise(done => {
    asked.set(ask, done)
    setTimeout(() => { if (asked.delete(ask)) done(null) }, 1500)
  })
}

/** Documents that are open beside the one on the screen. */
export const held = new WeakSet<object>()
export function letGo(pdfDoc: any) {
  held.delete(pdfDoc)
  // Whoever still reads from it gets a moment to finish
  setTimeout(() => { if (!held.has(pdfDoc) && usePDFStore.getState().pdfDoc !== pdfDoc) for (const d of new Set([pdfDoc, newest(pdfDoc)])) d.loadingTask?.destroy().catch(() => {}) }, 4000)
}

// A document that was put away, or replaced by a newer version of itself, holds
// a whole copy of the file in each worker
usePDFStore.subscribe((s, before) => {
  if (before.pdfDoc === s.pdfDoc) return
  if (!s.pdfDoc && worker) { ready = null; send({ type: 'close' }) }
  if (before.pdfDoc && !held.has(before.pdfDoc)) letGo(before.pdfDoc)
})
