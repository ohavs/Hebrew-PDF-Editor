import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, type PDFPage } from 'pdf-lib'
import { shown } from './pdfExport'

/** How much goes from each side of the page as it is read, in parts of its width and height. */
export interface Cut { top: number; right: number; bottom: number; left: number }
export const WHOLE: Cut = { top: 0, right: 0, bottom: 0, left: 0 }
const N = (name: string) => PDFName.of(name)
const quarters = (page: PDFPage) => (((page.getRotation().angle / 90) % 4) + 4) % 4

/** Shows a part of each page. What is outside stays in the file, unseen, as in every other program. */
export function cropPages(doc: PDFDocument, which: number[], cut: Cut) {
  const seen = [cut.top, cut.right, cut.bottom, cut.left]
  for (const i of which) {
    const page = doc.getPage(i), { x, y, width, height } = shown(page), k = quarters(page)
    // A page that is kept lying down has its sides elsewhere
    const [top, right, bottom, left] = seen.map((_, side) => seen[(side + k) % 4])
    page.setCropBox(x + left * width, y + bottom * height, width * (1 - left - right), height * (1 - top - bottom))
  }
}

/** The whole page again. False if nothing was hidden. */
export function uncropPages(doc: PDFDocument, which: number[]): boolean {
  let any = false
  for (const i of which) {
    const page = doc.getPage(i), all = page.getMediaBox(), now = shown(page)
    if (Math.abs(all.width - now.width) + Math.abs(all.height - now.height) < 0.5) continue
    page.setCropBox(all.x, all.y, all.width, all.height)
    any = true
  }
  return any
}

/** Points, for a page that stands. */
export const PAPERS = { A3: [841.89, 1190.55], A4: [595.28, 841.89], A5: [419.53, 595.28], Letter: [612, 792] } as const
export type Paper = keyof typeof PAPERS
/** The paper as this page lies on it. */
export const paperFor = (paper: readonly [number, number], width: number, height: number): [number, number] =>
  (width > height) === (paper[0] > paper[1]) ? [paper[0], paper[1]] : [paper[1], paper[0]]

/** Puts each page on paper of this size, as large as it goes and in the middle. */
export function resizePages(doc: PDFDocument, which: number[], paper: readonly [number, number]) {
  const { context } = doc
  const stream = (code: string) => context.register(context.stream(code))
  for (const i of which) {
    const page = doc.getPage(i), { x, y, width, height } = shown(page)
    const [W, H] = paperFor(paper, width, height), s = Math.min(W / width, H / height)
    const dx = (W - width * s) / 2 - x * s, dy = (H - height * s) / 2 - y * s, n = (v: number) => v.toFixed(5)
    // What was cropped away must not come back in the new margin
    const before = stream(`q ${n(s)} 0 0 ${n(s)} ${n(dx)} ${n(dy)} cm ${n(x)} ${n(y)} ${n(width)} ${n(height)} re W n\n`), after = stream('\nQ')
    const old = page.node.get(N('Contents')), there = context.lookup(old)
    const parts = there instanceof PDFArray ? there.asArray() : old ? [old] : []
    page.node.set(N('Contents'), context.obj([before, ...parts, after]))
    for (const box of ['TrimBox', 'BleedBox', 'ArtBox']) page.node.delete(N(box))
    page.setMediaBox(0, 0, W, H)
    page.setCropBox(0, 0, W, H)
    moveNotes(page, v => v * s + dx, v => v * s + dy)
  }
}

/** Comments, links and fields are placed on the page apart from what is drawn on it. */
function moveNotes(page: PDFPage, X: (v: number) => number, Y: (v: number) => number) {
  const { context } = page.doc
  const moved = (list: PDFArray): PDFArray => {
    const all = list.asArray().map((v, i) => {
      const o = context.lookup(v)
      return o instanceof PDFArray ? moved(o) : o instanceof PDFNumber ? PDFNumber.of((i % 2 ? Y : X)(o.asNumber())) : v
    })
    return context.obj(all) as PDFArray
  }
  const notes = page.node.Annots(), done = new Set<unknown>()
  for (let i = 0; i < (notes?.size() ?? 0); i++) {
    const note = context.lookup(notes!.get(i))
    if (!(note instanceof PDFDict) || done.has(note)) continue
    done.add(note)
    for (const key of ['Rect', 'QuadPoints', 'InkList', 'Vertices', 'L', 'CL']) {
      const at = note.lookup(N(key))
      if (at instanceof PDFArray) note.set(N(key), moved(at))
    }
    const popup = note.get(N('Popup')), window = context.lookup(popup)
    if (popup instanceof PDFRef && window instanceof PDFDict && !done.has(window)) {
      const at = window.lookup(N('Rect'))
      if (at instanceof PDFArray) { window.set(N('Rect'), moved(at)); done.add(window) }
    }
  }
}

/**
 * What can go from the sides of a page, as it is drawn: the paper that is all one
 * colour, less a little so that nothing touches the edge. Null for an empty page.
 */
export function emptySides(canvas: HTMLCanvasElement): Cut | null {
  const { width: w, height: h } = canvas, { data } = canvas.getContext('2d')!.getImageData(0, 0, w, h)
  const ink = (x: number, y: number) => { const p = (y * w + x) * 4; return data[p] < 235 || data[p + 1] < 235 || data[p + 2] < 235 }
  let top = h, bottom = -1, left = w, right = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink(x, y)) {
    if (y < top) top = y
    bottom = y
    if (x < left) left = x
    if (x > right) right = x
  }
  if (bottom < 0) return null
  const AIR = 0.02, part = (v: number) => Math.max(0, v - AIR)
  return { top: part(top / h), bottom: part((h - 1 - bottom) / h), left: part(left / w), right: part((w - 1 - right) / w) }
}
export const least = (a: Cut, b: Cut): Cut => ({ top: Math.min(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom), left: Math.min(a.left, b.left) })
