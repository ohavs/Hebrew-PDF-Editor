import { useAnnotationsStore, usePDFStore, useUIStore } from '.'
import { paintObjects } from '../edit/paint'
import { renderThumbnail } from '../render/pages'
import { getMeta, hasFile, saveSession, sessionIdForName, type PdfSession } from '../utils/sessions'
import { useLibrary } from './library'
import type { Annotation } from './types'

// Wide enough to stay sharp while it grows into the page
const THUMB_WIDTH = 360

// Build a small thumbnail dataURL from the first page of the loaded doc.
async function buildThumbnail(pdfDoc: any, pageIndex: number, turned: number, objects: Annotation[]): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = 0
  await renderThumbnail(pdfDoc, pageIndex, canvas, THUMB_WIDTH, turned)
  if (canvas.width && objects.length) await paintObjects(canvas, objects, THUMB_WIDTH / (usePDFStore.getState().pageInfos[pageIndex]?.width ?? 595))
  return canvas.width ? canvas.toDataURL('image/jpeg', 0.75) : ''
}

/** Where the bytes of an open document are already kept. */
export const keptAs = new WeakMap<Uint8Array, string>()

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
/** Once everything that was put away has been written. */
export const persisted = () => saving

async function persist(pdf: ReturnType<typeof usePDFStore.getState>, ann: ReturnType<typeof useAnnotationsStore.getState>) {
  const id = sessionIdForName(pdf.fileName)
  const existing = await getMeta(id)
  const first = pdf.pageOrder[0] ?? 0
  const turned = pdf.pageInfos[first]?.rotation || 0
  const bytes = pdf.pdfBytes!
  // What was put on the first page is seen in its picture: how much there is of it tells when that is to be drawn again
  const on = ann.annotations.filter(a => a.pageIndex === first), amount = on.reduce((n, a) => n + 1 + ('content' in a ? a.content.length : 0), 0)
  const thumbOf = [bytes.byteLength, first, turned, ...amount ? [amount] : []].join()
  const pictured = existing?.thumbOf === thumbOf && !!existing.thumbnail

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
    thumbnail: existing?.thumbnail ?? '',
    thumbOf: existing?.thumbOf,
    fileSize: bytes.byteLength,
    createdAt: existing?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
    unsaved: pdf.unsaved,
    formDeclined: pdf.formDeclined,
    origin: pdf.origin ?? undefined,
  }
  try {
    await saveSession(session, kept ? undefined : bytes)
    // Checked after, not before: when the app is closing there is no time for it
    if (kept && !await hasFile(kept)) await saveSession(session, bytes)
    keptAs.set(bytes, file)
    useLibrary.getState().refresh()
    // The work first: whoever closes the app a moment later has it. The picture can wait.
    const thumbnail = !pictured && pdf.pdfDoc && await buildThumbnail(pdf.pdfDoc, first, turned, on)
    if (!thumbnail) return
    await saveSession({ ...session, thumbnail, thumbOf })
    useLibrary.getState().refresh()
  } catch (e: any) {
    if (e?.name === 'StorageFullError') {
      useUIStore.getState().addToast(
        'האחסון מלא — השמירה האוטומטית מושבתת. כדאי להוריד את הקובץ, או למחוק מסמכים ישנים.',
        'error')
    }
  }
}
