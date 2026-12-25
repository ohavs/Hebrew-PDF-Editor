import { create } from 'zustand'
import * as pdfjsLib from 'pdfjs-dist'
import { hasMoreText, newest, readText } from '../edit/pageText'
import { bitmapOf } from '../render/pages'
import { belongs, openForDrawing } from '../render/renderer'
import { sourceOptions } from '../render/source'
import { usePDFStore, useUIStore } from '../store'
import { persistCurrentSession } from '../store/keep'
import { keepPassword, lock, passwordOf, unlock } from '../utils/lock'
import { closeReader, readAnyWay, scaleFor } from './reader'
import type { Line } from './words'

/** Text is being read out of the pictures in the open document. `at` counts the pages. */
export const useReading = create<{ doc: object | null; at: number; of: number }>()(() => ({ doc: null, at: 0, of: 0 }))
let stop: AbortController | null = null
/** What was read until now stays. */
export const stopReading = () => stop?.abort()

const letters = (s: string) => s.match(/[\p{L}\p{N}]/gu)?.length ?? 0
/** Pages that were read already. One that had nothing to read is not asked for again. */
const tried = new WeakMap<object, Set<number>>()

/** Whether one picture takes most of the page, as when a scanner's program wrote a line of its own under the scan */
async function isPicture(pdfDoc: any, n: number): Promise<boolean> {
  const { OPS, Util } = pdfjsLib as any, page = await pdfDoc.getPage(n + 1), { fnArray, argsArray } = await page.getOperatorList(), [x0, y0, x1, y1] = page.view
  page.cleanup()
  let now = [1, 0, 0, 1, 0, 0]
  const before: number[][] = [], images = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject])
  for (let i = 0; i < fnArray.length; i++) {
    const f = fnArray[i], a = argsArray[i]
    if (f === OPS.save) before.push(now)
    else if (f === OPS.restore) now = before.pop() ?? now
    else if (f === OPS.transform) now = Util.transform(now, a)
    else if (f === OPS.paintFormXObjectBegin) { before.push(now); if (a?.[0]) now = Util.transform(now, a[0]) }
    else if (f === OPS.paintFormXObjectEnd) now = before.pop() ?? now
    else if (images.has(f) && Math.abs(now[0] * now[3] - now[1] * now[2]) > (x1 - x0) * (y1 - y0) * .5) return true
  }
  return false
}

/** The pages whose words are only a picture, in the order they are shown. */
export async function pagesWithoutText(live: () => boolean = () => true): Promise<number[]> {
  const { pdfDoc, pageOrder } = usePDFStore.getState(), out: number[] = []
  for (const p of pageOrder) {
    if (!live() || usePDFStore.getState().pdfDoc !== pdfDoc) return []
    if (tried.get(pdfDoc)?.has(p)) continue
    const n = (await readText(pdfDoc, p)).raw.runs.reduce((n, r) => n + letters(r.str), 0)
    if (!n || (n < 60 && await isPicture(newest(pdfDoc), p).catch(() => false))) out.push(p)
  }
  return out
}

interface Got { page: number; lines: Line[]; turn: number }
/** The words of these pages, what is being looked at first. */
async function readPages(pdfDoc: any, pages: number[], stop: AbortSignal): Promise<Got[]> {
  const { pageInfos, currentPage } = usePDFStore.getState(), got: Got[] = [], from = Math.max(0, pages.indexOf(currentPage))
  for (const [i, n] of [...pages.slice(from), ...pages.slice(0, from)].entries()) {
    useReading.setState({ at: i + 1, of: pages.length })
    const page = await pdfDoc.getPage(n + 1), turn = page.rotate + (pageInfos[n]?.rotation ?? 0), { width, height } = page.getViewport({ scale: 1, rotation: turn })
    const picture = await bitmapOf(pdfDoc, n, scaleFor(width, height), pageInfos[n]?.rotation ?? 0, stop)
    if (!picture) break
    const { lines, turn: more } = await readAnyWay(picture)
    if (stop.aborted) break
    tried.set(pdfDoc, (tried.get(pdfDoc) ?? new Set()).add(n))
    // What the page says in letters of its own is not said twice
    const own = more ? [] : (await readText(pdfDoc, n)).raw.runs
    const fresh = lines.map(l => ({ ...l, words: l.words.filter(w => { const x = (w.x0 + w.x1) / 2 * width, y = (w.y0 + w.y1) / 2 * height; return !own.some(r => x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height) }) })).filter(l => l.words.length)
    if (fresh.length) got.push({ page: n, lines: fresh, turn: turn + more })
  }
  return got
}

async function keepWords(pdfDoc: object, got: Got[]) {
  const { PDFDocument } = await import('pdf-lib'), { writeWords } = await import('./layer'), { pdfBytes } = usePDFStore.getState()
  const doc = await PDFDocument.load(await unlock(pdfBytes!)), pages = doc.getPages()
  for (const { page, lines, turn } of got) writeWords(doc, pages[page], lines, turn)
  const password = passwordOf(pdfBytes)
  let bytes = await doc.save()
  if (password) { bytes = await lock(bytes, password); keepPassword(bytes, password) }
  const fresh = await pdfjsLib.getDocument({ ...sourceOptions(), data: bytes.slice(), password: password || undefined }).promise
  // Something else changed the file meanwhile
  if (usePDFStore.getState().pdfDoc !== pdfDoc || usePDFStore.getState().pdfBytes !== pdfBytes) { fresh.loadingTask.destroy(); throw new Error('the file is not the one that was read') }
  usePDFStore.setState({ pdfBytes: bytes, unsaved: true, hasUnsavedChanges: true })
  belongs(pdfDoc, openForDrawing(bytes.slice().buffer, password || undefined))
  hasMoreText(pdfDoc, fresh)
  // It took a while to read: closing the app right after must not lose it
  void persistCurrentSession()
}

let going: Promise<boolean> | null = null
/** Reads the pages that are only pictures and writes their words into the open file, under the pictures. Says how it went, unless it is `quiet`. False when it did not come to its end. */
export const readDocument = (pages?: number[], quiet = false): Promise<boolean> => going ??= read(pages, quiet).finally(() => { going = null })
/** Before a file is made of what is written in the document: pages that are only pictures are read. False when it was stopped, or another document is open now. */
export async function readFirst(): Promise<boolean> {
  if (going && !await going) return false
  const pages = await pagesWithoutText()
  return !pages.length || readDocument(pages, true)
}
async function read(pages: number[] | undefined, quiet: boolean): Promise<boolean> {
  const { addToast } = useUIStore.getState(), { pdfDoc } = usePDFStore.getState(), here = () => usePDFStore.getState().pdfDoc === pdfDoc
  if (!pdfDoc) return false
  const mine = stop = new AbortController(), gone = usePDFStore.subscribe(() => { if (!here()) mine.abort() })
  useReading.setState({ doc: pdfDoc, at: 0, of: 0 })
  try {
    const which = pages ?? await pagesWithoutText(() => !mine.signal.aborted), got = await readPages(pdfDoc, which, mine.signal)
    if (!here()) return false
    if (got.length) await keepWords(pdfDoc, got)
    if (quiet && !mine.signal.aborted) return true
    if (got.length) addToast(got.length === 1 ? 'הטקסט בדף זוהה. אפשר לחפש, לסמן ולהעתיק' : `הטקסט זוהה ב-${got.length} דפים. אפשר לחפש, לסמן ולהעתיק`, 'success')
    else if (!mine.signal.aborted) { addToast('לא נמצא טקסט מודפס שאפשר לקרוא', 'warning'); usePDFStore.setState(s => ({ texts: s.texts + 1 })) }
    return !mine.signal.aborted
  } catch (e) { console.error(e); addToast('זיהוי הטקסט לא הצליח', 'error'); return false } finally {
    gone()
    closeReader()
    if (stop === mine) stop = null
    useReading.setState({ doc: null, at: 0, of: 0 })
  }
}
