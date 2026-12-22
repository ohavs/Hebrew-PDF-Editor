import { PDFArray, PDFDict, PDFName, PDFPage, type PDFDocument, type PDFObject } from 'pdf-lib'
import * as pdfjsLib from 'pdfjs-dist'
import { sourceOptions } from '../render/source'
import type { Rect } from '../store/types'
import { sweep, withPages } from './copyPages'

/*
 * What is covered leaves the file. A page is a program that draws, and to take a
 * few letters out of any program there may be is a work of its own; a picture of the page as
 * it is seen holds nothing else. So a covered page becomes that picture, and
 * whatever else in the file knew what it said goes: notes and fields under the
 * cover, and the description of the text for those who hear it read.
 */
const N = (name: string) => PDFName.of(name)
const DOTS = 200 / 72, MOST = 16e6

const meets = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
function placeOf(note: PDFDict): Rect | null {
  const r = note.lookup(N('Rect'))
  if (!(r instanceof PDFArray) || r.size() < 4) return null
  const [a, b, c, d] = r.asArray().map(v => Number(String(note.context.lookup(v))))
  return { x: Math.min(a, c), y: Math.min(b, d), width: Math.abs(c - a), height: Math.abs(d - b) }
}

/** `covers` are in the page's own units, by page. `box` is the part of a page that is shown. */
export async function eraseUnder(pdf: PDFDocument, covers: Map<number, Rect[]>, box: (page: PDFPage) => Rect) {
  const { context, catalog } = pdf, pages = pdf.getPages(), which = [...covers.keys()], gone = new Set<PDFObject>()
  const rest = new Map<number, PDFObject[]>()
  for (const i of which) {
    const notes = (pages[i].node.Annots()?.asArray() ?? []).map(ref => [ref, context.lookup(ref)] as const).filter((n): n is readonly [PDFObject, PDFDict] => n[1] instanceof PDFDict)
    const under = notes.filter(([, n]) => { const at = placeOf(n); return !at || covers.get(i)!.some(c => meets(at, c)) })
    under.forEach(([, n]) => gone.add(n))
    // The window of a note, and the answers to it, say what it said
    for (let more = true; more;) {
      more = false
      for (const [, n] of notes) if (!gone.has(n) && ['IRT', 'Parent'].some(k => gone.has(n.lookup(N(k))!))) { gone.add(n); more = true }
    }
    rest.set(i, notes.filter(([, n]) => !gone.has(n)).map(([ref]) => ref))
    // In the picture, what goes; the others stay as they are, on top of it
    pages[i].node.set(N('Annots'), context.obj(under.map(([ref]) => ref)))
  }

  const task = pdfjsLib.getDocument({ ...sourceOptions(), data: await (await withPages(pdf, which)).save() })
  try {
    const seen = await task.promise
    for (const [k, i] of which.entries()) {
      const page = await seen.getPage(k + 1), plain = page.getViewport({ scale: 1, rotation: 0 })
      const viewport = page.getViewport({ scale: Math.min(DOTS, Math.sqrt(MOST / (plain.width * plain.height))), rotation: 0 })
      const draw = async (annotationMode: number) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) }), c = canvas.getContext('2d')!
        c.fillStyle = '#ffffff'
        c.fillRect(0, 0, canvas.width, canvas.height)
        await page.render({ canvasContext: c, viewport, annotationMode } as any).promise
        return canvas
      }
      const { DISABLE, ENABLE } = pdfjsLib.AnnotationMode, canvas = await draw(DISABLE)
      if (pages[i].node.Annots()?.size()) {
        // Notes and fields are drawn over the page, and so over the cover: they are seen beside it only
        const all = await draw(ENABLE), c = all.getContext('2d')!
        for (const r of covers.get(i)!) {
          const [x1, y1, x2, y2] = viewport.convertToViewportRectangle([r.x, r.y, r.x + r.width, r.y + r.height])
          const x = Math.floor(Math.min(x1, x2)), y = Math.floor(Math.min(y1, y2)), w = Math.ceil(Math.max(x1, x2)) - x, h = Math.ceil(Math.max(y1, y2)) - y
          c.drawImage(canvas, x, y, w, h, x, y, w, h)
        }
        canvas.getContext('2d')!.drawImage(all, 0, 0)
        all.width = 0
      }
      page.cleanup()
      const picture = await pdf.embedJpg(await (await new Promise<Blob>((done, no) => canvas.toBlob(b => b ? done(b) : no(new Error('no picture')), 'image/jpeg', 0.9))).arrayBuffer())
      canvas.width = 0
      const { node, ref } = pages[i], at = box(pages[i])
      for (const key of ['Thumb', 'PieceInfo', 'Metadata', 'StructParents', 'AA', 'B']) node.delete(N(key))
      node.set(N('Contents'), context.obj([]))
      node.set(N('Resources'), context.obj({ Font: {}, XObject: {}, ExtGState: {} }))
      node.set(N('Annots'), context.obj(rest.get(i)!))
      // A new one: the old remembers what it was drawing in
      PDFPage.of(node, ref, pdf).drawImage(picture, at)
    }
  } finally { task.destroy() }

  // What a page does not hold itself it takes from the group it is in, and there it would all still be
  const groups = new Set<PDFDict>()
  for (const { node } of pages) {
    if (!node.has(N('Resources'))) { const own = node.getInheritableAttribute(N('Resources')); if (own) node.set(N('Resources'), own) }
    for (let up = node.Parent(); up; up = up.Parent()) groups.add(up)
  }
  groups.forEach(g => g.delete(N('Resources')))
  catalog.delete(N('StructTreeRoot'))
  catalog.delete(N('MarkInfo'))

  const form = catalog.lookup(N('AcroForm')), fields = form instanceof PDFDict ? form.lookup(N('Fields')) : null
  if (form instanceof PDFDict && fields instanceof PDFArray) {
    let less = false
    const stays = (o: PDFObject | undefined, depth: number): boolean => {
      if (!(o instanceof PDFDict) || gone.has(o)) { less = true; return false }
      const kids = o.lookup(N('Kids'))
      if (!(kids instanceof PDFArray) || !kids.size() || depth > 40) return true
      const left = kids.asArray().filter(k => stays(context.lookup(k), depth + 1))
      if (left.length < kids.size()) o.set(N('Kids'), context.obj(left))
      if (!left.length) gone.add(o)
      return left.length > 0
    }
    form.set(N('Fields'), context.obj(fields.asArray().filter(f => stays(context.lookup(f), 0))))
    if (less) {
      form.delete(N('XFA')) // the same answers once more
      const order = form.lookup(N('CO'))
      if (order instanceof PDFArray) form.set(N('CO'), context.obj(order.asArray().filter(f => !gone.has(context.lookup(f)!))))
    }
  }
  sweep(context)
}
