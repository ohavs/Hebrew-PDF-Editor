import { usePDFStore } from '../store'
import { emptied, type Blank } from './blank'
import { drawPage } from './renderer'

// pdf.js refuses to draw twice on one canvas at a time, so whatever is drawn
// here waits for what came before it on the same canvas
const renderChains = new WeakMap<HTMLCanvasElement, Promise<unknown>>()

/** Run `job` only once whatever else is drawing on this canvas is done. */
function queueOnCanvas<T>(canvas: HTMLCanvasElement, job: () => Promise<T>): Promise<T> {
  const chain = (renderChains.get(canvas) ?? Promise.resolve()).then(job, job)
  renderChains.set(canvas, chain.catch(() => {}))
  return chain
}

const IS_COARSE = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
// iOS Safari fails silently above ~16.7M canvas pixels
const MAX_CANVAS_AREA = 16_000_000

/** Draws on this thread, for the pages the worker cannot do. */
function drawHere(pdfDoc: any, pageIndex: number, canvas: HTMLCanvasElement, scale: number, rotation: number, signal: AbortSignal, blank?: Blank): Promise<boolean> {
  return queueOnCanvas(canvas, async () => {
    if (signal.aborted) return false
    const page = await pdfDoc.getPage(pageIndex + 1)
    if (signal.aborted) return false
    const viewport = page.getViewport({ scale, rotation: turn(page.rotate + rotation) })
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const task = page.render({ canvas: null, canvasContext: canvas.getContext('2d', { alpha: false })!, viewport, background: 'white', ...emptied(pdfDoc, blank) })
    const stop = () => task.cancel()
    signal.addEventListener('abort', stop)
    try { await task.promise } finally { signal.removeEventListener('abort', stop); page.cleanup() }
    return true
  })
}

const turn = (deg: number) => ((deg || 0) % 360 + 360) % 360

function show(bitmap: ImageBitmap, canvas: HTMLCanvasElement) {
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d', { alpha: false })!.drawImage(bitmap, 0, 0)
  bitmap.close()
}

/** The page as a picture `scale` times its size in points, or null if it was called off. */
export async function bitmapOf(pdfDoc: any, pageIndex: number, scale: number, rotation: number, signal: AbortSignal): Promise<ImageBitmap | null> {
  const got = await drawPage(pdfDoc, pageIndex, scale, rotation, 9, signal)
  if (got === 'cancelled') return null
  if (got !== 'cannot') return got
  const canvas = document.createElement('canvas')
  try { return await drawHere(pdfDoc, pageIndex, canvas, scale, rotation, signal) ? await createImageBitmap(canvas) : null } finally { canvas.width = 0 }
}

/**
 * Draws a page to fill `cssWidth` sharply. Resolves true once it is on the
 * canvas, false if it was called off; `onPart` is told when a long page shows
 * something on its way.
 */
export async function renderPage(pdfDoc: any, pageIndex: number, canvas: HTMLCanvasElement, { zoom, rotation = 0, rank = 0, signal, onPart, blank }: {
  zoom: number; rotation?: number; rank?: number; signal: AbortSignal; onPart?: () => void; blank?: Blank
}): Promise<boolean> {
  try {
    const page = await pdfDoc.getPage(pageIndex + 1)
    if (signal.aborted) return false
    const { width, height } = page.getViewport({ scale: 1, rotation: turn(page.rotate + rotation) })
    usePDFStore.getState().setPageSizes(pageIndex, [{ width, height }], true)
    // Two dots of the drawing for each dot of an ordinary screen keeps small
    // print crisp; past that only memory grows
    const dots = Math.min(Math.max(window.devicePixelRatio || 1, 2), IS_COARSE ? 2.5 : 3)
    const scale = Math.min(zoom * dots, Math.sqrt(MAX_CANVAS_AREA / (width * height)))
    const got = await drawPage(pdfDoc, pageIndex, scale, rotation, rank, signal, part => {
      if (signal.aborted) return part.close()
      show(part, canvas)
      onPart?.()
    }, blank)
    if (got === 'cancelled') return false
    if (got === 'cannot') return await drawHere(pdfDoc, pageIndex, canvas, scale, rotation, signal, blank)
    if (signal.aborted) { got.close(); return false }
    show(got, canvas)
    return true
  } catch (e: any) {
    if (!signal.aborted && e?.name !== 'RenderingCancelledException') console.error('page not drawn', e)
    return false
  }
}

const none = new AbortController().signal

/** A small picture of a page. Bitmap only: its size on screen is the caller's. */
export async function renderThumbnail(pdfDoc: any, pageIndex: number, canvas: HTMLCanvasElement, width = 150, rotation = 0, signal: AbortSignal = none): Promise<void> {
  try {
    const page = await pdfDoc.getPage(pageIndex + 1)
    const scale = width / page.getViewport({ scale: 1, rotation: turn(page.rotate + rotation) }).width
    const got = await drawPage(pdfDoc, pageIndex, scale, rotation, 5, signal)
    if (got === 'cannot') await drawHere(pdfDoc, pageIndex, canvas, scale, rotation, signal)
    else if (got !== 'cancelled') show(got, canvas)
  } catch (e: any) {
    if (e?.name !== 'RenderingCancelledException') console.warn('thumbnail not drawn', e)
  }
}
