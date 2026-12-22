import { useCallback, useEffect, useRef } from 'react'
import { usePDFStore, useAnnotationsStore, useUIStore } from '../store'
import { usePDF } from './usePDF'
import {
  saveSession, getSession, getMeta,
  sessionIdForName, type PdfSession,
} from '../utils/sessions'
import { useLibrary, lastPage } from '../store/library'

// Wide enough to stay sharp while it grows into the page
const THUMB_WIDTH = 360

// Build a small thumbnail dataURL from the first page of the loaded doc.
async function buildThumbnail(pdfDoc: any, pageIndex: number, turned: number): Promise<string> {
  try {
    const page = await pdfDoc.getPage(pageIndex + 1)
    const rotation = (page.rotate + turned) % 360
    const scale = THUMB_WIDTH / page.getViewport({ scale: 1, rotation }).width
    const v = page.getViewport({ scale, rotation })
    const canvas = document.createElement('canvas')
    canvas.width = v.width
    canvas.height = v.height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport: v }).promise
    page.cleanup()
    return canvas.toDataURL('image/jpeg', 0.75)
  } catch {
    return ''
  }
}

/**
 * Persist the current editing state into IndexedDB.
 * Says so when the storage is full, so the user is never silently left without
 * the autosave they think they have.
 */
export async function persistCurrentSession(): Promise<void> {
  const pdf = usePDFStore.getState()
  const ann = useAnnotationsStore.getState()
  if (!pdf.pdfBytes || !pdf.fileName) return

  const id = sessionIdForName(pdf.fileName)
  const existing = await getMeta(id)
  const first = pdf.pageOrder[0] ?? 0
  const turned = pdf.pageInfos[first]?.rotation || 0
  const thumbOf = [pdf.pdfBytes.byteLength, first, turned].join()
  const thumb = existing?.thumbOf === thumbOf && existing.thumbnail ? existing.thumbnail
    : pdf.pdfDoc ? await buildThumbnail(pdf.pdfDoc, first, turned) : existing?.thumbnail ?? ''

  const session: PdfSession = {
    id,
    name: pdf.fileName,
    pdfBytes: pdf.pdfBytes.slice().buffer,
    annotations: ann.annotations,
    formFields: ann.formFields,
    pageOrder: pdf.pageOrder,
    pageInfos: pdf.pageInfos,
    watermark: pdf.watermark,
    pageNumbers: pdf.pageNumbers,
    pageCount: pdf.pageCount,
    currentPage: pdf.currentPage,
    zoom: pdf.zoom,
    thumbnail: thumb,
    thumbOf,
    fileSize: pdf.pdfBytes.byteLength,
    createdAt: existing?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
    unsaved: pdf.unsaved,
  }
  try {
    await saveSession(session)
    useLibrary.getState().refresh()
  } catch (e: any) {
    if (e?.name === 'StorageFullError') {
      useUIStore.getState().addToast(
        'האחסון מלא — השמירה האוטומטית מושבתת. כדאי להוריד את הקובץ, או למחוק מסמכים ישנים.',
        'error')
    }
  }
}

export function useSessions() {
  const { loadPDF } = usePDF()
  const { addToast } = useUIStore()

  const resumeSession = useCallback(async (id: string) => {
    const session = await getSession(id)
    if (!session) { addToast('המסמך לא נמצא', 'error'); return false }
    const pdfDoc = await loadPDF(session.pdfBytes.slice(0), { name: session.name })
    if (!pdfDoc) return false
    // Restore the saved editing state on top of the freshly loaded document.
    usePDFStore.setState({
      fileName: session.name,
      pageOrder: session.pageOrder,
      pageInfos: session.pageInfos,
      watermark: (session as any).watermark ?? null,
      pageNumbers: (session as any).pageNumbers ?? null,
      currentPage: Math.min(lastPage(session.name) || session.currentPage, session.pageCount - 1),
      zoom: session.zoom,
      hasUnsavedChanges: false,
      unsaved: !!session.unsaved,
    })
    useAnnotationsStore.setState({
      annotations: session.annotations,
      formFields: session.formFields,
      past: [], future: [], selectedId: null,
    })
    return true
  }, [loadPDF, addToast])

  return { resumeSession }
}

/** Periodically persist the full session so work is never lost. */
export function useSessionAutosave() {
  const { fileName, pdfDoc, hasUnsavedChanges } = usePDFStore()
  const { autoSaveInterval } = useUIStore()
  const timerRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!fileName) return
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = setInterval(() => {
      if (usePDFStore.getState().hasUnsavedChanges) {
        persistCurrentSession()
        usePDFStore.getState().setHasUnsavedChanges(false)
      }
    }, Math.max(5, autoSaveInterval) * 1000) as unknown as number
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [fileName, autoSaveInterval, hasUnsavedChanges])

  // Persist a snapshot shortly after a document is opened, or rebuilt by a tool.
  useEffect(() => {
    if (!fileName || !pdfDoc) return
    const t = setTimeout(() => persistCurrentSession(), 1500)
    return () => clearTimeout(t)
  }, [fileName, pdfDoc])

  // Flush on app switch / tab close. Mobile browsers freeze or kill
  // backgrounded tabs immediately, so the interval alone loses up to
  // `autoSaveInterval` seconds of work on every app switch.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden' && usePDFStore.getState().hasUnsavedChanges) {
        persistCurrentSession()
        usePDFStore.getState().setHasUnsavedChanges(false)
      }
    }
    const flushAlways = () => {
      if (usePDFStore.getState().hasUnsavedChanges) persistCurrentSession()
    }
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', flushAlways)
    return () => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', flushAlways)
    }
  }, [])
}
