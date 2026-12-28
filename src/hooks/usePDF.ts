import * as pdfjsLib from 'pdfjs-dist'
import { usePDFStore, useAnnotationsStore, useUIStore } from '../store'
import { lookForForm } from '../forms/state'
import { lastPage } from '../store/library'
import { nameFor, park } from '../store/tabs'
import { isLocked, keepPassword, lock, passwordOf } from '../utils/lock'
import { askPassword } from '../components/ui/PromptDialog'
import { parserBoot, sourceOptions } from '../render/source'
import { applySizes, atHand, belongs, openForDrawing } from '../render/renderer'

pdfjsLib.GlobalWorkerOptions.workerSrc = parserBoot()

export interface LoadOptions {
  name?: string
  preserveAnnotations?: boolean
  /** The same document with other pages: what is on them now, and in the steps that can be taken back */
  notes?: Pick<ReturnType<typeof useAnnotationsStore.getState>, 'annotations' | 'past' | 'future'>
  /** Made here, so no file holds it yet */
  made?: boolean
  /** The name is this very document's, even if work is kept under it */
  known?: boolean
  /** What the file held when it came from outside, see `originOf` */
  origin?: string
}

/** Opens a document in a tab of its own, or in the place of the one that is open, when it is that one rebuilt. */
export async function loadPDF(source: File | string | ArrayBuffer, opts?: LoadOptions) {
  const { setPdfDoc, setIsLoading, addRecentFile } = usePDFStore.getState()
  const { loadFromStorage } = useAnnotationsStore.getState()
  const { addToast } = useUIStore.getState()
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

    let bytes = new Uint8Array(data)
    setIsLoading(true, 30)

    // What a tool made of a document that has a password stays closed with it
    const was = usePDFStore.getState()
    let password = was.pdfDoc && was.fileName === name && !isLocked(bytes) ? passwordOf(was.pdfBytes) : ''
    if (password) bytes = await lock(bytes, password)

    // Opened twice at once: here for its text and structure, and in the worker
    // that draws the pages
    let drawn = openForDrawing(bytes.slice().buffer, password || undefined)
    const known = password
    const loadingTask = pdfjsLib.getDocument({ ...sourceOptions(), data: bytes.slice(), password: password || undefined })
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
    if (password !== known) drawn = openForDrawing(bytes.slice().buffer, password)
    setIsLoading(true, 95)

    const fileSize = source instanceof File ? source.size : data.byteLength
    // A tool rebuilt a document whose form is being filled in: it goes on being filled in
    const before = usePDFStore.getState(), filling = !!before.pdfDoc && before.fileName === name && useAnnotationsStore.getState().formFields.length > 0
    if (!before.pdfDoc || before.fileName !== name) {
      if (!opts?.known) name = await nameFor(name)
      park()
    }
    // Another tab may have been looked at while this one was opening
    if (!atHand(drawn)) drawn = openForDrawing(bytes.slice().buffer, password || undefined)
    belongs(pdfDoc, drawn)
    setPdfDoc(pdfDoc, bytes, name, pdfDoc.numPages)
    if (password) keepPassword(bytes, password)
    if (opts?.origin) usePDFStore.setState({ origin: opts.origin })
    if (opts?.made) usePDFStore.setState({ unsaved: true })
    if (opts?.notes) useAnnotationsStore.setState({ ...opts.notes, formFields: [], selectedIds: [], selectedId: null })
    else if (!opts?.preserveAnnotations) loadFromStorage(name)
    addRecentFile(name, fileSize)
    // Back to where reading stopped
    usePDFStore.getState().setCurrentPage(Math.min(lastPage(name), pdfDoc.numPages - 1))
    applySizes()
    setIsLoading(false)

    if (!opts?.preserveAnnotations) lookForForm(pdfDoc, filling)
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
}

export const usePDF = () => ({ loadPDF })
