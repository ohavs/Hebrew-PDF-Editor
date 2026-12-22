import { useEffect, useRef } from 'react'
import { usePDFStore, useAnnotationsStore, useUIStore, usePick } from '../store'
import { keptAs, persistCurrentSession } from '../store/keep'
import { lastPage } from '../store/library'
import { applySizes } from '../render/renderer'
import { getSession, sessionBytes } from '../utils/sessions'
import { loadPDF } from './usePDF'

/** Opens a kept document as it was left. */
export async function resumeSession(id: string) {
  const { addToast } = useUIStore.getState()
  const session = await getSession(id)
  if (!session) { addToast('המסמך לא נמצא', 'error'); return false }
  const data = await sessionBytes(session).catch(() => null)
  if (!data) { addToast('המסמך לא נמצא', 'error'); return false }
  const pdfDoc = await loadPDF(data, { name: session.name, known: true, origin: session.origin })
  if (!pdfDoc) return false
  if (session.file) keptAs.set(usePDFStore.getState().pdfBytes!, session.file)
  // Restore the saved editing state on top of the freshly loaded document.
  usePDFStore.setState({
    fileName: session.name,
    // A file that was only put away was never looked into
    ...(session.pageInfos.length ? { pageOrder: session.pageOrder, pageInfos: session.pageInfos } : {}),
    watermark: (session as any).watermark ?? null,
    pageNumbers: (session as any).pageNumbers ?? null,
    currentPage: Math.min(lastPage(session.name) || session.currentPage, pdfDoc.numPages - 1),
    ...(session.zoom ? { zoom: session.zoom } : {}),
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
