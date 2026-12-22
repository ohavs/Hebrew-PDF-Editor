import { useCallback, useEffect, useRef } from 'react'
import { usePDFStore, useAnnotationsStore, useUIStore, usePick } from '../store'
import { usePDF, renderThumbnail } from './usePDF'
import {
  saveSession, getSession, getMeta, sessionBytes, hasFile,
  sessionIdForName, type PdfSession,
} from '../utils/sessions'
import { useLibrary, lastPage } from '../store/library'
import { applySizes } from '../render/renderer'

// Wide enough to stay sharp while it grows into the page
const THUMB_WIDTH = 360

// Build a small thumbnail dataURL from the first page of the loaded doc.
async function buildThumbnail(pdfDoc: any, pageIndex: number, turned: number): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = 0
  await renderThumbnail(pdfDoc, pageIndex, canvas, THUMB_WIDTH, turned)
  return canvas.width ? canvas.toDataURL('image/jpeg', 0.75) : ''
}

/** Where the bytes of an open document are already kept. */
const keptAs = new WeakMap<Uint8Array, string>()

/**
 * Persist the current editing state into IndexedDB.
 * Says so when the storage is full, so the user is never silently left without
 * the autosave they think they have.
 */
export function persistCurrentSession(): Promise<unknown> {
  // What there is now, however long the one before takes
  const pdf = usePDFStore.getState()
  const ann = useAnnotationsStore.getState()
  if (!pdf.pdfBytes || !pdf.fileName) return Promise.resolve()
  return saving = saving.then(() => persist(pdf, ann)).catch(console.error)
}
let saving: Promise<unknown> = Promise.resolve()

async function persist(pdf: ReturnType<typeof usePDFStore.getState>, ann: ReturnType<typeof useAnnotationsStore.getState>) {
  const id = sessionIdForName(pdf.fileName)
  const existing = await getMeta(id)
  const first = pdf.pageOrder[0] ?? 0
  const turned = pdf.pageInfos[first]?.rotation || 0
  const bytes = pdf.pdfBytes!
  const thumbOf = [bytes.byteLength, first, turned].join()
  const thumb = existing?.thumbOf === thumbOf && existing.thumbnail ? existing.thumbnail
    : pdf.pdfDoc ? await buildThumbnail(pdf.pdfDoc, first, turned) : existing?.thumbnail ?? ''

  const kept = keptAs.get(bytes)
  const file = kept ?? `${Date.now()}_${Math.random().toString(36).slice(2)}`

  const session: PdfSession = {
    id,
    name: pdf.fileName,
    file,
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
    fileSize: bytes.byteLength,
    createdAt: existing?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
    unsaved: pdf.unsaved,
    formDeclined: pdf.formDeclined,
  }
  try {
    await saveSession(session, kept ? undefined : bytes)
    // Checked after, not before: when the app is closing there is no time for it
    if (kept && !await hasFile(kept)) await saveSession(session, bytes)
    keptAs.set(bytes, file)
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
  const { addToast } = usePick(useUIStore, 'addToast')

  const resumeSession = useCallback(async (id: string) => {
    const session = await getSession(id)
    if (!session) { addToast('המסמך לא נמצא', 'error'); return false }
    const data = await sessionBytes(session).catch(() => null)
    if (!data) { addToast('המסמך לא נמצא', 'error'); return false }
    const pdfDoc = await loadPDF(data, { name: session.name })
    if (!pdfDoc) return false
    if (session.file) keptAs.set(usePDFStore.getState().pdfBytes!, session.file)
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
      formDeclined: !!session.formDeclined,
    })
    // The sizes it was saved with are guesses for pages never looked at
    applySizes()
    useAnnotationsStore.setState({
      annotations: session.annotations,
      formFields: session.formFields,
      past: [], future: [], selectedIds: [], selectedId: null,
    })
    return true
  }, [loadPDF, addToast])

  return { resumeSession }
}

/** Periodically persist the full session so work is never lost. */
export function useSessionAutosave() {
  const { fileName, pdfDoc } = usePick(usePDFStore, 'fileName', 'pdfDoc')
  const { autoSaveInterval } = usePick(useUIStore, 'autoSaveInterval')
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
  }, [fileName, autoSaveInterval])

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
