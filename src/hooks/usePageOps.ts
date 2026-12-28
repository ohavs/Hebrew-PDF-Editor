import { PDFDocument } from 'pdf-lib'
import { v4 as uuidv4 } from 'uuid'
import { usePDFStore, useAnnotationsStore, useUIStore, usePick, reflow } from '../store'
import type { Annotation } from '../store/types'
import { stopTyping } from '../edit/gestures'
import { carriedOn } from '../edit/flow'
import { movedLink } from '../edit/link'
import { loadPDF } from './usePDF'
import { persistCurrentSession } from '../store/keep'
import { changed } from '../forms/read'
import { carryForm } from '../forms/write'
import { copyPages, withPages } from '../utils/copyPages'
import { keepingLabels, readLabels, writeLabels } from '../utils/pageLabels'
import { embedAnnotationsIntoPdf, shareOrDownload, downloadBlob, triggerDownload } from '../utils/pdfExport'
import { lock, passwordOf, unlock } from '../utils/lock'
import { askFileName, openFile } from '../components/ui/PromptDialog'
import { saveOver } from '../native/original'
import { loadEditedForText, parseRanges } from '../components/tools/toolsShared'

/**
 * Bake annotations + display order + rotation into fresh bytes.
 * Live decorations (watermark / page numbers) are included only when
 * `withDecorations` is set — final outputs (save, split, compress, images)
 * want them; intermediate rebuilds (organize ops, merge-reload) must NOT
 * bake them, or they would duplicate on the next save.
 * A document that has a password comes out without it: see `closedAgain`.
 */
export async function editedBytes(opts?: { withDecorations?: boolean; keepText?: boolean; /** Without what was put on the pages */ bare?: boolean; /** The same pages out of another file */ of?: Uint8Array }): Promise<Uint8Array> {
  const { pdfBytes: kept, pageInfos, pageOrder, watermark, pageNumbers } = usePDFStore.getState()
  const { annotations: own, formFields } = useAnnotationsStore.getState(), annotations = opts?.bare ? [] : own
  if (!kept) throw new Error('no pdf')
  const pdfBytes = opts?.of ?? await unlock(kept)
  const decorations = opts?.withDecorations ? { watermark, pageNumbers } : undefined
  const hasRotation = pageInfos.some(i => (i?.rotation || 0) % 360 !== 0)
  const isIdentity = pageOrder.every((n, i) => n === i)
  if (annotations.length === 0 && !formFields.some(changed) && !hasRotation && isIdentity && !decorations?.watermark && !decorations?.pageNumbers) {
    return pdfBytes.slice()
  }
  return embedAnnotationsIntoPdf(pdfBytes, annotations, formFields, pageInfos, pageOrder, decorations, opts?.keepText)
}
export const useEditedBytes = () => editedBytes

/**
 * The open document with other pages than it had. What was put on the pages is not
 * written into them: it goes along, and can still be changed. `make` is given the
 * pages as they are shown and tells of each page of the new document which of them
 * it was, or null for a new one.
 */
export async function otherPages(make: (now: PDFDocument) => Promise<{ doc: PDFDocument; from: Array<number | null> }>, of?: Uint8Array): Promise<boolean> {
  // Whoever is in the middle of writing something is done with it
  stopTyping()
  const { fileName } = usePDFStore.getState()
  const { doc, from } = await make(await PDFDocument.load(await editedBytes({ bare: true, of }))), bytes = await doc.save()
  const { pageOrder, pageInfos, pageLabels, currentPage } = usePDFStore.getState(), { annotations, past, future, formFields } = useAnnotationsStore.getState()
  // The same mark in every step, so that a copy is the same thing in all of them
  const mark = uuidv4().slice(0, 8), turned = new Set(pageInfos.flatMap((p, i) => (p?.rotation || 0) % 360 ? [i] : []))
  const carry = (all: Annotation[]) => carried(all, pageOrder, from, mark, turned)
  // The answers of a form are read from the file again, and steps of theirs would bring back others
  const steps = (list: typeof past) => formFields.length ? [] : list.map(s => ({ annotations: carry(s.annotations), formFields: [] }))
  if (!await loadPDF(bytes.buffer as ArrayBuffer, { name: fileName, notes: { annotations: carry(annotations), past: steps(past), future: steps(future) } })) return false
  usePDFStore.getState().setPageLabels(from.map(at => at === null ? null : pageLabels[pageOrder[at]] ?? null))
  // The page that was looked at, wherever it is now
  const looked = from.indexOf(pageOrder.indexOf(currentPage))
  if (looked >= 0) usePDFStore.getState().setCurrentPage(looked)
  return true
}

/**
 * What is on the pages of a document, on the pages it has now. A page that is there twice
 * has things of its own. A page that lies on its side (`turned`) is now that way for good,
 * and nothing on it makes room for anything else.
 */
function carried(all: Annotation[], order: number[], from: Array<number | null>, mark: string, turned: Set<number>): Annotation[] {
  const seen = new Set<number>(), to = (page: number) => from.indexOf(order.indexOf(page))
  return from.flatMap((at, pageIndex) => {
    if (at === null) return []
    const was = order[at], again = seen.has(was)
    seen.add(was)
    return all.filter(a => a.pageIndex === was).map((a): Annotation => ({
      ...a, pageIndex, id: again ? `${a.id}~${mark}${pageIndex}` : a.id, ...a.link ? { link: movedLink(a.link, to) } : {},
      ...a.flow && turned.has(was) && 'rect' in a ? { flow: { part: a.flow.part, column: a.flow.column, y: a.rect.y, height: a.rect.height } } : {},
    }))
  })
}
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i)

/** An empty page after the one at `pos`. */
export const blankAfter = (pos: number, size: [number, number] = [595, 842]) => otherPages(async doc => {
  const from: Array<number | null> = doc.getPageIndices()
  keepingLabels(doc, pos + 1, 1, () => doc.insertPage(pos + 1, size))
  from.splice(pos + 1, 0, null)
  return { doc, from }
})

/** A page that was made here is full: what does not go in goes on, on a new page after it. */
export async function goOnNextPage(page: number): Promise<void> {
  stopTyping()
  const { pageInfos, pageOrder } = usePDFStore.getState(), { width, height } = pageInfos[page], pos = pageOrder.indexOf(page), notes = useAnnotationsStore
  const { annotations } = notes.getState(), { addToast } = useUIStore.getState()
  if (!carriedOn(annotations, page, height, -1)) return addToast('אין כאן מקום טוב לעבור בו לדף חדש. אפשר לקצר את הטקסט', 'warning')
  notes.getState().pushHistory()
  if (!await blankAfter(pos, [width, height])) return
  const moved = carriedOn(notes.getState().annotations, pos, height, pos + 1)!
  notes.setState({ annotations: moved })
  reflow([pos, pos + 1])
  usePDFStore.getState().setCurrentPage(pos + 1)
  const steps = notes.getState().past.length
  addToast('סוף הדף עבר לדף חדש', 'info', !steps ? undefined : async () => {
    while (notes.getState().past.length >= steps) notes.getState().undo()
    await otherPages(async src => { const from = src.getPageIndices().filter(i => i !== pos + 1); return { doc: await withPages(src, from), from } })
  })
}

/** A file made of the open document, closed with the password that opened it. */
export const closedAgain = (bytes: Uint8Array) => {
  const password = passwordOf(usePDFStore.getState().pdfBytes)
  return password ? lock(bytes, password) : Promise.resolve(bytes)
}

/**
 * Finish the document from anywhere — every tool panel gets this, so
 * completing a task never requires a detour through the editor. Bakes
 * annotations, page order, rotations and live decorations, and for a
 * download asks for a file name.
 *
 * Download and share are separate on purpose: a button labelled "download"
 * that opened the system share sheet instead was the single most confusing
 * thing in the editor. Sharing leaves no file on the device, so it asks for
 * no name either: the document goes as it is called.
 */
const savedToFile = () => {
  usePDFStore.setState({ unsaved: false })
  void persistCurrentSession()
  // The photographs it was made of are not needed any more
  if (madeAnew()) import('../scan/pages').then(m => m.useWritten.setState({ done: true })).catch(() => {})
}
/** A document whose pages were made here out of paper: its text is text boxes, and it can be a Word file as well as a PDF. */
const madeAnew = () => useAnnotationsStore.getState().annotations.some(a => a.flow)
const KINDS = [{ value: '.docx', label: 'Word' }, { value: '.pdf', label: 'PDF' }]

export function useDownloadDocument() {
  const { fileName, pdfDoc } = usePick(usePDFStore, 'fileName', 'pdfDoc')
  const { addToast } = usePick(useUIStore, 'addToast')
  const getEdited = useEditedBytes()

  const finish = async (mode: 'download' | 'share', opts?: { suffix?: string }): Promise<boolean> => {
    if (!pdfDoc) return false
    const edited = async () => closedAgain(await getEdited({ withDecorations: true }))
    if (mode === 'download') {
      const over = await saveOver(edited)
      if (over === true) savedToFile()
      if (over !== 'copy') return over
    }
    const base = fileName.replace(/\.pdf$/i, ''), anew = madeAnew()
    const outName = mode === 'share' ? `${base}${opts?.suffix ?? ''}.pdf` : await askFileName(`${base}${opts?.suffix ?? (anew ? '' : '-ערוך')}.pdf`, '.pdf', anew ? KINDS : undefined)
    if (!outName) return false
    try {
      if (outName.endsWith('.docx')) {
        const doc = await loadEditedForText(getEdited), docx = await (await import('../layout/word')).wordOf(doc).finally(() => doc.destroy())
        if (!docx) { addToast('אין במסמך טקסט', 'warning'); return false }
        await triggerDownload(new Blob([docx.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), outName)
        savedToFile()
        addToast('קובץ Word ירד בהצלחה', 'success')
        return true
      }
      const bytes = await edited()
      if (mode === 'share') {
        const outcome = await shareOrDownload(bytes, outName)
        if (outcome === 'cancelled') return false
        savedToFile()
        if (outcome === 'downloaded') addToast('אין כאן חלון שיתוף, ולכן הקובץ ירד', 'info')
      } else {
        await downloadBlob(bytes, outName)
        savedToFile()
        addToast(passwordOf(usePDFStore.getState().pdfBytes) ? 'הקובץ ירד, עם אותה סיסמה' : 'הקובץ ירד בהצלחה', 'success')
      }
      return true
    } catch (e) {
      console.error(e)
      addToast(mode === 'share' ? 'שגיאה בשיתוף' : 'שגיאה בהורדה', 'error')
      return false
    }
  }

  return {
    download: (opts?: { suffix?: string }) => finish('download', opts),
    share: (opts?: { suffix?: string }) => finish('share', opts),
    canDownload: !!pdfDoc,
  }
}

/**
 * Page-level document operations shared by the organize panel and the
 * mobile page list. All positions are DISPLAY positions (index into
 * pageOrder), since getEdited() bakes the display order into the bytes.
 */
export function usePageOps() {
  const { fileName, pageCount } = usePick(usePDFStore, 'fileName', 'pageCount')
  const { addToast, confirm, promptText } = usePick(useUIStore, 'addToast', 'confirm', 'promptText')
  const getEdited = useEditedBytes()

  /** Current labels re-based to display order (the order getEdited bakes). */
  const bakedLabels = (): (string | null)[] => {
    const { pageOrder, pageLabels } = usePDFStore.getState()
    return pageOrder.map(n => pageLabels[n] ?? null)
  }

  /** The document with other pages than it had: `order` gets their numbers and gives the new ones. */
  const rebuild = (order: (now: number[]) => number[]) => otherPages(async src => { const from = order(src.getPageIndices()); return { doc: await withPages(src, from), from } })

  const deletePage = async (pos: number): Promise<boolean> => {
    if (pageCount <= 1) { addToast('לא ניתן למחוק את הדף היחיד', 'error'); return false }
    const ok = await confirm({
      title: 'מחיקת דף',
      message: `דף ${pos + 1} יימחק מהמסמך. להמשיך?`,
      confirmLabel: 'מחק', danger: true,
    })
    if (!ok) return false
    try {
      if (!await rebuild(now => now.filter(i => i !== pos))) return false
      addToast('הדף נמחק', 'success')
      return true
    } catch (e) { console.error(e); addToast('שגיאה במחיקה', 'error'); return false }
  }

  const duplicatePage = async (pos: number): Promise<boolean> => {
    try {
      const labels = bakedLabels()
      labels.splice(pos + 1, 0, `עותק של עמוד ${pos + 1}`)
      if (!await rebuild(now => [...now.slice(0, pos + 1), ...now.slice(pos)])) return false
      usePDFStore.getState().setPageLabels(labels)
      addToast(`עמוד ${pos + 1} שוכפל — העותק נוסף אחריו`, 'success')
      return true
    } catch (e) { console.error(e); addToast('שגיאה בשכפול', 'error'); return false }
  }

  const addBlankAfter = async (pos: number, size?: [number, number]): Promise<boolean> => {
    try {
      const labels = bakedLabels()
      labels.splice(pos + 1, 0, 'דף ריק')
      if (!await blankAfter(pos, size)) return false
      usePDFStore.getState().setPageLabels(labels)
      addToast('דף ריק הוסף', 'success')
      return true
    } catch (e) { console.error(e); addToast('שגיאה בהוספה', 'error'); return false }
  }

  /** Pages of another file, all or some, after the one at `pos`. */
  const addFromFile = async (file: File, pos: number): Promise<boolean> => {
    try {
      const bytes = await openFile(file)
      if (!bytes) return false
      const other = await PDFDocument.load(bytes), n = other.getPageCount()
      const asked = n === 1 ? '1' : await promptText({ title: `אילו דפים להוסיף, מתוך ${n}?`, value: `1-${n}`, note: 'אפשר גם חלק מהם, למשל: 1-3, 8', confirmLabel: 'הוספה' })
      if (asked === null) return false
      const wanted = parseRanges(asked, n)
      if (!wanted.length) { addToast('אין בקובץ דפים כאלה', 'error'); return false }
      const labels = bakedLabels()
      labels.splice(pos + 1, 0, ...wanted.map(p => `${file.name.replace(/\.pdf$/i, '')} · ${p}`))
      if (!await otherPages(async doc => {
        const from: Array<number | null> = doc.getPageIndices(), pages = await copyPages(other, doc, wanted.map(p => p - 1)), theirs = readLabels(other)
        keepingLabels(doc, pos + 1, pages.length, () => pages.forEach((p, i) => doc.insertPage(pos + 1 + i, p)), wanted.map(p => theirs?.[p - 1] ?? null))
        carryForm(other, doc)
        from.splice(pos + 1, 0, ...pages.map(() => null))
        return { doc, from }
      })) return false
      usePDFStore.getState().setPageLabels(labels)
      addToast(wanted.length === 1 ? 'דף אחד נוסף' : `${wanted.length} דפים נוספו`, 'success')
      return true
    } catch (e) {
      console.error(e)
      addToast('לא ניתן להוסיף את הקובץ הזה', 'error')
      return false
    }
  }

  /** Changes the pages where they are. What gives false changed nothing. */
  const changePages = async (change: (doc: PDFDocument) => boolean | void): Promise<boolean> => {
    // What was put on the pages becomes a part of them here
    if (madeAnew() && !await confirm({ title: 'הטקסט יהפוך לתמונה', message: 'אחרי השינוי אי אפשר יהיה לערוך את הטקסט במסמך הזה, וגם לא לשמור אותו כ-Word. להמשיך?', confirmLabel: 'להמשיך' })) return false
    const labels = bakedLabels(), { pageOrder, currentPage } = usePDFStore.getState(), at = Math.max(0, pageOrder.indexOf(currentPage))
    const doc = await PDFDocument.load(await getEdited())
    if (change(doc) === false) return false
    if (!await loadPDF((await doc.save()).buffer as ArrayBuffer, { name: fileName, notes: { annotations: [], past: [], future: [] } })) return false
    usePDFStore.getState().setPageLabels(labels)
    usePDFStore.getState().setCurrentPage(at)
    return true
  }

  /** `count` more pages at the end, drawn by whoever asks. */
  const addPages = async (add: (doc: PDFDocument) => Promise<unknown>, count: number, name: string): Promise<boolean> => {
    const labels = [...bakedLabels(), ...Array.from({ length: count }, (_, i) => count === 1 ? name : `${name} · ${i + 1}`)]
    const had = usePDFStore.getState().pageOrder.length
    if (!await otherPages(async doc => {
      const theirs = readLabels(doc)
      await add(doc)
      if (theirs) writeLabels(doc, [...theirs.slice(0, had), ...Array.from({ length: count }, () => null)])
      return { doc, from: [...upTo(had), ...Array.from({ length: count }, () => null)] }
    })) return false
    usePDFStore.getState().setPageLabels(labels)
    usePDFStore.getState().setCurrentPage(had)
    addToast(count === 1 ? 'דף אחד נוסף' : `${count} דפים נוספו`, 'success')
    return true
  }

  const rotateAllPages = async (): Promise<boolean> => {
    const { pageOrder, rotatePage } = usePDFStore.getState()
    for (const page of pageOrder) rotatePage(page, 90)
    addToast('כל הדפים סובבו', 'success')
    return true
  }

  return { rebuild, deletePage, duplicatePage, addBlankAfter, addFromFile, addPages, rotateAllPages, changePages, getEdited }
}
