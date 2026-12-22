import { useNavigate } from 'react-router-dom'
import { usePDFStore, useAnnotationsStore } from '../store'
import { useLibrary } from '../store/library'
import { sessionIdForName, type SessionMeta } from '../utils/sessions'
import { usePDF } from './usePDF'
import { persistCurrentSession, useSessions } from './useSessions'

/** Put the open document away, with everything done to it. */
export async function closeDocument(only?: unknown) {
  const { pdfDoc, clearPdf } = usePDFStore.getState()
  if (!pdfDoc || (only && only !== pdfDoc)) return
  await persistCurrentSession()
  if (usePDFStore.getState().pdfDoc !== pdfDoc) return
  clearPdf()
  useAnnotationsStore.setState({ annotations: [], formFields: [], past: [], future: [], selectedIds: [], selectedId: null })
}

export const isOpen = (d: SessionMeta) => {
  const { pdfDoc, fileName } = usePDFStore.getState()
  return !!pdfDoc && sessionIdForName(fileName) === d.id
}

/** Opening documents, from anywhere, and going to where they are used. */
export function useDocuments() {
  const navigate = useNavigate()
  const { loadPDF } = usePDF()
  const { resumeSession } = useSessions()

  /** Go first and load there: the screen answers the finger at once. */
  const go = async (to: string | null, load: () => Promise<unknown>) => {
    await closeDocument()
    usePDFStore.getState().setIsLoading(true, 0)
    if (to) navigate(to)
    const loaded = await load()
    if (!loaded) {
      usePDFStore.getState().setIsLoading(false)
      useLibrary.getState().setHero(null)
      if (to) navigate('/', { replace: true })
    }
    return !!loaded
  }

  return {
    openFile: (file: File, to: string | null = '/editor') => go(to, () => loadPDF(file)),
    openBytes: (data: ArrayBuffer | Promise<ArrayBuffer>, name: string, to: string | null = '/editor') => go(to, async () => loadPDF(await data, { name })),
    openUrl: (url: string) => go('/editor', () => loadPDF(url)),
    openSaved: async (d: SessionMeta, to: string | null = '/editor') => {
      if (isOpen(d)) { if (to) navigate(to); return true }
      return go(to, () => resumeSession(d.id))
    },
  }
}

/** To the recycle bin, with everything done to it so far. */
export async function trashDocument(d: SessionMeta) {
  if (isOpen(d)) await closeDocument()
  return useLibrary.getState().trash(d.id)
}
