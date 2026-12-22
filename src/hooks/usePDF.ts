import { useCallback } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import { usePDFStore } from '../store'
import { useAnnotationsStore } from '../store'
import { useUIStore } from '../store'
import { detectFormFields } from '../utils/formFields'
import { lastPage } from '../store/library'
import { askPassword } from '../components/ui/PromptDialog'
import { parserBoot, sourceOptions } from '../render/source'
import { applySizes, belongs, drawPage, openForDrawing } from '../render/renderer'

pdfjsLib.GlobalWorkerOptions.workerSrc = parserBoot()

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

export function usePDF() {
  const { setPdfDoc, setIsLoading, addRecentFile } = usePDFStore.getState()
  const { loadFromStorage } = useAnnotationsStore.getState()
  const { addToast } = useUIStore.getState()

  const loadPDF = useCallback(async (
    source: File | string | ArrayBuffer,
    opts?: { name?: string; preserveAnnotations?: boolean; /** Made here, so no file holds it yet */ made?: boolean }
  ) => {
    setIsLoading(true, 0)
    // Declared outside the try so the catch can tell a cancelled password
    // dialog from a document that genuinely would not open
    let passwordCancelled = false
    try {
      let data: ArrayBuffer
      let name = opts?.name || 'document.pdf'

      if (source instanceof File) {
        data = await source.arrayBuffer()
        if (!opts?.name) name = source.name
      } else if (typeof source === 'string') {
        const resp = await fetch(source)
        if (!resp.ok) throw new Error('Network error')
        data = await resp.arrayBuffer()
        if (!opts?.name) {
          const parts = source.split('/')
          name = decodeURIComponent(parts[parts.length - 1] || 'document.pdf')
          if (!name.endsWith('.pdf')) name += '.pdf'
        }
      } else {
        data = source
      }

      const bytes = new Uint8Array(data)
      setIsLoading(true, 30)

      // Opened twice at once: here for its text and structure, and in the worker
      // that draws the pages
      let drawn = openForDrawing(bytes.slice().buffer)
      let password = ''
      const loadingTask = pdfjsLib.getDocument({ ...sourceOptions(), data: bytes.slice() })
      loadingTask.onProgress = (p: { loaded: number; total: number }) => {
        if (p.total > 0) setIsLoading(true, 30 + Math.round((p.loaded / p.total) * 60))
      }
      // Password-protected PDFs (bank statements, payslips...) — ask instead
      // of failing with a generic load error. reason 2 = the last one was wrong.
      //
      // pdf.js calls this without waiting, so the answer is handed back when
      // the dialog closes rather than returned from here. Cancelling has to
      // reject the load explicitly, or the task would wait for a password that
      // is never coming.
      loadingTask.onPassword = (updatePassword: (pw: string) => void, reason: number) => {
        askPassword(reason === 2).then(pw => {
          if (pw) { password = pw; updatePassword(pw); return }
          // Nothing here can reject the load, so the task is destroyed and the
          // pending promise rejects on its own; the flag says the rejection
          // was asked for and needs no error shouted about it
          passwordCancelled = true
          loadingTask.destroy()
        })
      }

      const pdfDoc = await loadingTask.promise
      if (password) drawn = openForDrawing(bytes.slice().buffer, password)
      belongs(pdfDoc, drawn)
      setIsLoading(true, 95)

      const fileSize = source instanceof File ? source.size : data.byteLength
      setPdfDoc(pdfDoc, bytes, name, pdfDoc.numPages)
      if (opts?.made) usePDFStore.setState({ unsaved: true })
      if (!opts?.preserveAnnotations) loadFromStorage(name)
      addRecentFile(name, fileSize)
      // Back to where reading stopped
      usePDFStore.getState().setCurrentPage(Math.min(lastPage(name), pdfDoc.numPages - 1))
      applySizes()
      setIsLoading(false)

      // Scan for AcroForm widgets in the background — it walks every page,
      // and the document is already usable without it. Anything restored
      // from storage wins, so a half-filled form isn't wiped on reopen.
      if (!opts?.preserveAnnotations && !useAnnotationsStore.getState().formFields.length) {
        detectFormFields(pdfDoc).then(fields => {
          if (!fields.length) return
          if (usePDFStore.getState().pdfDoc !== pdfDoc) return // a newer document won
          if (useAnnotationsStore.getState().formFields.length) return
          // Found in the file, not filled in by anyone
          const { unsaved } = usePDFStore.getState()
          useAnnotationsStore.getState().importFormFields(fields)
          usePDFStore.setState({ unsaved })
          addToast(`זוהה טופס עם ${fields.length} שדות — אפשר למלא אותו ישירות`, 'success')
        }).catch(e => console.warn('form detection failed', e))
      }
      return pdfDoc
    } catch (err: any) {
      setIsLoading(false)
      // Backing out of the password dialog is a decision, not a failure
      if (passwordCancelled) return null
      console.error('loadPDF failed', err)
      const msg = err?.name === 'PasswordException'
        ? 'הקובץ מוגן בסיסמה'
        : err?.message?.includes('Invalid PDF') ? 'הקובץ אינו PDF תקין' : 'שגיאה בטעינת הקובץ'
      addToast(msg, 'error')
      return null
    }
  }, [])

  return { loadPDF }
}

/** Draws on this thread, for the pages the worker cannot do. */
function drawHere(pdfDoc: any, pageIndex: number, canvas: HTMLCanvasElement, scale: number, rotation: number, signal: AbortSignal): Promise<boolean> {
  return queueOnCanvas(canvas, async () => {
    if (signal.aborted) return false
    const page = await pdfDoc.getPage(pageIndex + 1)
    if (signal.aborted) return false
    const viewport = page.getViewport({ scale, rotation: turn(page.rotate + rotation) })
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const task = page.render({ canvas: null, canvasContext: canvas.getContext('2d', { alpha: false })!, viewport, background: 'white' })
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

/**
 * Draws a page to fill `cssWidth` sharply. Resolves true once it is on the
 * canvas, false if it was called off; `onPart` is told when a long page shows
 * something on its way.
 */
export async function renderPage(pdfDoc: any, pageIndex: number, canvas: HTMLCanvasElement, { zoom, rotation = 0, rank = 0, signal, onPart }: {
  zoom: number; rotation?: number; rank?: number; signal: AbortSignal; onPart?: () => void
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
    })
    if (got === 'cancelled') return false
    if (got === 'cannot') return await drawHere(pdfDoc, pageIndex, canvas, scale, rotation, signal)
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
