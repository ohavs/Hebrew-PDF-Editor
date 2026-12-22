/**
 * Draws pages away from the interface.
 *
 * pdf.js reads a file in a worker but paints it on the thread that asked, and a
 * busy page can take many seconds of painting. Doing that here keeps the app
 * answering while it happens. One page at a time: the first one asked for is
 * the one being waited for.
 */
import './polyfill'
import { getDocument, PDFWorker, type PDFDocumentLoadingTask, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist'
import { emptied, type Blank } from './blank'
import { parserBoot, sourceOptions } from './source'

export interface Size { width: number; height: number }
export interface Font { name: string; bold: boolean; italic: boolean; serif: boolean }
export type ToWorker =
  | { type: 'open'; doc: number; data: ArrayBuffer; password?: string; base: string }
  | { type: 'draw'; job: number; doc: number; page: number; scale: number; rotation: number; parts: boolean; /** Fields whose answers the interface shows by itself */ blank?: Blank }
  | { type: 'cancel'; job: number }
  | { type: 'font'; ask: number; doc: number; page: number; index: number }
  | { type: 'close' }
export type FromWorker =
  | { type: 'opened'; doc: number }
  | { type: 'failed'; doc: number }
  | { type: 'sizes'; doc: number; from: number; sizes: Size[] }
  | { type: 'drawn' | 'part'; job: number; bitmap: ImageBitmap }
  | { type: 'gone'; job: number; why: 'cancelled' | 'cannot' }
  | { type: 'font'; ask: number; font: Font | null }

const post = (m: FromWorker, transfer: Transferable[] = []) => (self as any).postMessage(m, transfer)

class Canvases {
  create(width: number, height: number) {
    const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height))
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) }
  }
  reset(c: { canvas: OffscreenCanvas }, width: number, height: number) { c.canvas.width = width; c.canvas.height = height }
  destroy(c: { canvas: OffscreenCanvas | null; context: unknown }) { if (c.canvas) c.canvas.width = c.canvas.height = 0; c.canvas = c.context = null }
}

// Some effects are done with SVG filters, which need a page's DOM. A page that
// asks for one is handed back, to be painted the ordinary way.
let needsDom = false
class Filters {
  private no(map?: unknown) { if (map !== undefined) needsDom = true; return 'none' }
  addFilter(maps: unknown) { return maps ? this.no(maps) : 'none' }
  addHCMFilter() { return 'none' }
  addHighlightHCMFilter() { return 'none' }
  addAlphaFilter(map: unknown) { return this.no(map) }
  addLuminosityFilter() { needsDom = true; return 'none' }
  destroy() {}
}

let current: { id: number; pdf: Promise<PDFDocumentProxy>; close: () => void } | null = null
// A page that was just drawn is likely to be drawn again, larger
const warm: PDFPageProxy[] = []

function open({ doc, data, password, base }: Extract<ToWorker, { type: 'open' }>) {
  current?.close()
  warm.length = 0
  const url = parserBoot()
  const port = new Worker(url, { type: 'module' })
  let task: PDFDocumentLoadingTask | undefined
  let closed = false
  // What is sent to it before it says that it is ready is lost
  const pdf = new Promise((ready, fail) => { port.addEventListener('message', ready, { once: true }); port.addEventListener('error', fail) }).then(() => {
    if (closed) throw new Error('closed')
    task = getDocument({
      ...sourceOptions(base), data, password,
      worker: new PDFWorker({ port: port as any }),
      CanvasFactory: Canvases as any, FilterFactory: Filters as any,
    })
    // Without a password there is no one here to ask
    task.onPassword = () => { throw new Error('password') }
    return task.promise
  })
  current = { id: doc, pdf, close: () => {
    closed = true
    Promise.resolve(task?.destroy()).catch(() => {}).finally(() => { port.terminate(); URL.revokeObjectURL(url) })
  } }
  pdf.then(pdf => { post({ type: 'opened', doc }); return measure(doc, pdf) }).catch(() => post({ type: 'failed', doc }))
}

/** The size of every page, so that the document has its true length from the start. */
async function measure(doc: number, pdf: PDFDocumentProxy) {
  const STEP = 50
  for (let from = 0; from < pdf.numPages; from += STEP) {
    const sizes = await Promise.all(Array.from({ length: Math.min(STEP, pdf.numPages - from) }, async (_, i) => {
      const { width, height } = (await pdf.getPage(from + i + 1)).getViewport({ scale: 1 })
      return { width, height }
    }))
    if (current?.id !== doc) return
    post({ type: 'sizes', doc, from, sizes })
  }
}

const cancelled = new Set<number>()
let drawing: { job: number; stop: () => void } | null = null

// Lets a "cancel" in between two slices of a long page
const pause = new MessageChannel()
const waiting: Array<() => void> = []
pause.port1.onmessage = () => waiting.shift()?.()

async function draw({ job, doc, page: index, scale, rotation, parts, blank }: Extract<ToWorker, { type: 'draw' }>) {
  if (cancelled.delete(job)) return post({ type: 'gone', job, why: 'cancelled' })
  if (current?.id !== doc) return post({ type: 'gone', job, why: 'cannot' })
  let stopped = false
  drawing = { job, stop: () => { stopped = true } }
  try {
    const pdf = await current.pdf, page = await pdf.getPage(index + 1)
    const viewport = page.getViewport({ scale, rotation: (((page.rotate + rotation) % 360) + 360) % 360 })
    const canvas = new OffscreenCanvas(Math.round(viewport.width), Math.round(viewport.height))
    needsDom = false
    if (!stopped) {
      const task = page.render({ canvas: null, canvasContext: canvas.getContext('2d', { alpha: false, willReadFrequently: true }) as any, viewport, background: 'white', ...emptied(pdf, blank) })
      drawing.stop = () => { stopped = true; task.cancel() }
      let shown = performance.now()
      task.onContinue = (go: () => void) => {
        // A page that takes long shows itself as it is drawn, instead of nothing
        const now = performance.now()
        if (parts && now - shown > 500) {
          shown = Infinity
          createImageBitmap(canvas).then(bitmap => {
            if (stopped) return bitmap.close()
            post({ type: 'part', job, bitmap }, [bitmap])
            shown = performance.now()
          })
        }
        waiting.push(go)
        pause.port2.postMessage(0)
      }
      await task.promise
      const at = warm.indexOf(page)
      if (at >= 0) warm.splice(at, 1)
      warm.push(page)
      if (warm.length > 3) warm.shift()!.cleanup()
    }
    if (stopped) return post({ type: 'gone', job, why: 'cancelled' })
    if (needsDom) return post({ type: 'gone', job, why: 'cannot' })
    const bitmap = canvas.transferToImageBitmap()
    post({ type: 'drawn', job, bitmap }, [bitmap])
  } catch (e) {
    if (!stopped) console.warn('page not drawn in the worker', e)
    post({ type: 'gone', job, why: stopped ? 'cancelled' : 'cannot' })
  } finally {
    drawing = null
    cancelled.delete(job)
  }
}

/** The font of one piece of a page's text. Known once the page was drawn, which it was: it is being looked at. */
async function font({ ask, doc, page: number, index }: Extract<ToWorker, { type: 'font' }>) {
  let found: Font | null = null
  try {
    if (current?.id === doc) {
      const page = await (await current.pdf).getPage(number + 1)
      const { items, styles } = await page.getTextContent()
      const id = (items[index] as any)?.fontName
      const f = id && page.commonObjs.has(id) ? page.commonObjs.get(id) : null
      const name = String(f?.name ?? '').replace(/^[A-Z]{6}\+/, '')
      if (id) found = {
        name,
        bold: !!f?.bold || !!f?.black || /bold|black|heavy|semibold|demi/i.test(name),
        italic: !!f?.italic || /italic|oblique/i.test(name),
        serif: styles[id]?.fontFamily === 'serif',
      }
    }
  } catch { /* a guess will do */ }
  post({ type: 'font', ask, font: found })
}

let last: Promise<unknown> = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'open') open(data)
  else if (data.type === 'close') { current?.close(); current = null; warm.length = 0 }
  else if (data.type === 'font') font(data)
  else if (data.type === 'draw') last = last.then(() => draw(data))
  else if (drawing?.job === data.job) drawing.stop()
  else cancelled.add(data.job)
}
