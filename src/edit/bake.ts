import {
  appendBezierCurve, closePath, degrees, fill, lineTo, moveTo, PDFHexString, PDFString, popGraphicsState, pushGraphicsState,
  setFillingRgbColor, setGraphicsState, setLineCap, setLineJoin, setLineWidth, setStrokingRgbColor, stroke,
  type PDFDocument, type PDFImage, type PDFOperator, type PDFPage,
} from 'pdf-lib'
import type { Annotation, ImageAnnotation, Point, Rect, StickyAnnotation } from '../store/types'
import { arrowPath, boxPath, centre, ellipsePath, ends, PIN, strips, strokePath, turnOf, type Path } from './geometry'
import { addLinks } from './link'
import { pictureOfStamp, STAMP_OPACITY } from './stamp'
import { solid } from './styles'
import { beyond, needFont, pictureOfText } from './text'
import { writeText } from './write'

/** From places on the page as it is seen to places in the file. */
export interface Mapper { point: (p: Point) => Point; turn: number }

export const rgb = (color: string): [number, number, number] => {
  const c = solid(color)
  return [1, 3, 5].map(i => (parseInt(c.slice(i, i + 2), 16) || 0) / 255) as [number, number, number]
}

/** Draws a path in the file, exactly as the screen draws it. */
export function drawPath(page: PDFPage, map: Mapper, path: Path, o: { stroke?: string; width?: number; fill?: string; opacity?: number; multiply?: boolean; butt?: boolean }) {
  const { context } = page.doc
  const state = page.node.newExtGState('Ed', context.obj({ Type: 'ExtGState', CA: o.opacity ?? 1, ca: o.opacity ?? 1, BM: o.multiply ? 'Multiply' : 'Normal' }))
  const ops: PDFOperator[] = [pushGraphicsState(), setGraphicsState(state)]
  if (o.stroke) ops.push(setStrokingRgbColor(...rgb(o.stroke)), setLineWidth(o.width ?? 1), setLineCap(o.butt ? 0 : 1), setLineJoin(o.butt ? 0 : 1))
  if (o.fill) ops.push(setFillingRgbColor(...rgb(o.fill)))
  const outline = path.map(([c, ...points]) => {
    const p = points.map(map.point)
    return c === 'M' ? moveTo(p[0].x, p[0].y) : c === 'L' ? lineTo(p[0].x, p[0].y) : c === 'C' ? appendBezierCurve(p[0].x, p[0].y, p[1].x, p[1].y, p[2].x, p[2].y) : closePath()
  })
  // One after the other, so that a see-through edge shows the filling under it, as on screen
  if (o.fill) ops.push(...outline, fill())
  if (o.stroke) ops.push(...outline, stroke())
  page.pushOperators(...ops, popGraphicsState())
}

/** Lays a picture over `r`, turned `deg` clockwise around its middle, on a page turned any way. */
export function drawPicture(page: PDFPage, map: Mapper, img: PDFImage, r: Rect, deg = 0, opacity = 1) {
  const c = map.point(centre(r)), angle = map.turn - deg, a = angle * Math.PI / 180, w = r.width / 2, h = r.height / 2
  page.drawImage(img, {
    x: c.x - (w * Math.cos(a) - h * Math.sin(a)), y: c.y - (w * Math.sin(a) + h * Math.cos(a)),
    width: r.width, height: r.height, rotate: degrees(angle), opacity,
  })
}

export async function embedCanvas(pdf: PDFDocument, canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'))
  return pdf.embedPng(await blob!.arrayBuffer())
}

const load = async (src: string) => { const img = new Image(); img.src = src; await img.decode(); return img }

/** A camera notes which way it was held, and only some programs look. */
function heldAside(b: Uint8Array): boolean {
  const u16 = (i: number, little = false) => little ? b[i] | b[i + 1] << 8 : b[i] << 8 | b[i + 1]
  for (let i = 2; i + 4 < b.length && b[i] === 0xff;) {
    if (b[i + 1] === 0xda) return false
    if (b[i + 1] === 0xe1 && String.fromCharCode(...b.subarray(i + 4, i + 8)) === 'Exif') {
      const t = i + 10, little = b[t] === 0x49, at = t + (little ? u16(t + 4, true) : u16(t + 6))
      for (let k = 0, n = u16(at, little); k < n; k++) { const e = at + 2 + k * 12; if (u16(e, little) === 0x112) return u16(e + 8, little) > 1 }
      return false
    }
    i += 2 + u16(i + 2)
  }
  return false
}

/** Any picture the browser can show, with its corners rounded if need be. */
export async function embedImage(pdf: PDFDocument, src: string, round?: { width: number; height: number; radius: number }): Promise<PDFImage> {
  if (!round?.radius) {
    const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), c => c.charCodeAt(0))
    if (bytes[0] === 0x89 && bytes[1] === 0x50) return pdf.embedPng(bytes)
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && !heldAside(bytes)) return pdf.embedJpg(bytes).catch(() => redrawn(pdf, src))
  }
  return redrawn(pdf, src, round)
}
async function redrawn(pdf: PDFDocument, src: string, round?: { width: number; height: number; radius: number }) {
  const img = await load(src), canvas = document.createElement('canvas')
  const w = canvas.width = img.naturalWidth || 1000, h = canvas.height = img.naturalHeight || 1000
  const c = canvas.getContext('2d')!
  if (round?.radius) {
    // Round on the page, even where the picture is stretched
    const rx = round.radius * w / round.width, ry = round.radius * h / round.height
    c.beginPath()
    c.roundRect(0, 0, w, h, new DOMPoint(rx, ry))
    c.clip()
  }
  c.drawImage(img, 0, 0, w, h)
  return embedCanvas(pdf, canvas)
}

/** A comment is written as what it is, so that every reader opens it and lists it. */
function addNote(pdf: PDFDocument, page: PDFPage, map: Mapper, a: StickyAnnotation) {
  const { context } = pdf
  const at = [map.point(a.position), map.point({ x: a.position.x + PIN, y: a.position.y + PIN })]
  const x = Math.min(at[0].x, at[1].x), y = Math.min(at[0].y, at[1].y)
  const [r, g, b] = rgb(a.color), n = (v: number) => v.toFixed(3)
  // The same pin as on the screen, in 24 by 24
  const drawing = `q ${n(r)} ${n(g)} ${n(b)} rg 0.3 0.3 0.3 RG 0.8 w 1 j 1 J 2 6 m 2 20 l 2 21.1 2.9 22 4 22 c 20 22 l 21.1 22 22 21.1 22 20 c 22 8 l 22 6.9 21.1 6 20 6 c 10 6 l 5 2 l 5 6 l 4 6 l 2.9 6 2 6.9 2 8 c h B 6.5 17 m 17.5 17 l S 6.5 13.5 m 17.5 13.5 l S 6.5 10 m 13 10 l S Q`
  const t = map.turn * Math.PI / 180, cos = Math.round(Math.cos(t)), sin = Math.round(Math.sin(t))
  const look = context.register(context.stream(drawing, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 24, 24], Matrix: [cos, sin, -sin, cos, 0, 0] }))
  const when = (ms: number) => PDFString.fromDate(new Date(ms))
  page.node.addAnnot(context.register(context.obj({
    Type: 'Annot', Subtype: 'Text', Name: 'Comment', Rect: [x, y, x + PIN, y + PIN], F: 4, C: [r, g, b],
    Contents: PDFHexString.fromText(a.content), T: PDFHexString.fromText(a.author || ''),
    CreationDate: when(a.createdAt), M: when(a.createdAt), AP: { N: look }, P: page.ref,
  })))
}

/** Puts one page's objects into the file, in the order they lie on the screen. `asText`: the text boxes are written as text, for whoever takes it out of the file. */
export async function bakeObjects(pdf: PDFDocument, page: PDFPage, map: Mapper, objects: Annotation[], asText = false) {
  const each = async (list: Annotation[], draw: (a: any) => unknown) => {
    // One that cannot be drawn does not take the others with it
    for (const a of list) try { await draw(a) } catch (e) { console.error('object not written', a.type, e); failed++ }
  }
  let failed = 0
  await each(objects.filter(a => a.type === 'textbox' && a.cover), a => drawPath(page, map, boxPath(a.cover.rect), { fill: a.cover.color }))
  const isMark = (a: Annotation) => a.type === 'highlight' || a.type === 'underline' || a.type === 'strikethrough'
  await each(objects.filter(isMark), a => { for (const r of strips(a)) drawPath(page, map, boxPath(r), { fill: a.color, opacity: a.opacity, multiply: true }) })
  await each(objects.filter(a => !isMark(a)), async (a: Annotation) => {
    switch (a.type) {
      case 'textbox': {
        if (a.gone || (!a.content.trim() && !a.backgroundColor && !a.borderWidth)) return
        if (asText) return writeText(pdf, page, map, a, true)
        await needFont(a)
        const edge = beyond(a), r = a.rect
        drawPicture(page, map, await embedCanvas(pdf, pictureOfText(a, 4, edge)), { x: r.x - edge, y: r.y - edge, width: r.width + edge * 2, height: r.height + edge * 2 }, turnOf(a), a.opacity ?? 1)
        // The words that a cover hides are still there, and would be found twice
        return a.cover ? undefined : writeText(pdf, page, map, a, false)
      }
      case 'stamp': return drawPicture(page, map, await embedCanvas(pdf, pictureOfStamp(a)), a.rect, turnOf(a), a.opacity ?? STAMP_OPACITY)
      case 'signature': return drawPicture(page, map, await embedImage(pdf, a.imageData), a.rect, turnOf(a), a.opacity ?? 1)
      case 'image': return drawPicture(page, map, await embedImage(pdf, a.imageData, { ...size(a), radius: Math.min(a.cornerRadius ?? 0, a.rect.width / 2, a.rect.height / 2) }), a.rect, turnOf(a), a.opacity)
      case 'draw': return drawPath(page, map, strokePath(a.points), { stroke: a.color, width: a.strokeWidth, opacity: a.opacity })
      case 'sticky': return addNote(pdf, page, map, a)
      case 'shape': {
        const filled = a.fillColor && a.fillColor !== 'transparent' ? a.fillColor : undefined
        if (a.shape === 'line' || a.shape === 'arrow') {
          const [p, q] = ends(a)
          return a.shape === 'arrow' ? drawPath(page, map, arrowPath(p, q, a.strokeWidth), { fill: a.strokeColor, opacity: a.opacity })
            : drawPath(page, map, [['M', p], ['L', q]], { stroke: a.strokeColor, width: a.strokeWidth, opacity: a.opacity })
        }
        return drawPath(page, map, a.shape === 'ellipse' ? ellipsePath(a.rect) : boxPath(a.rect), { fill: filled, stroke: a.strokeWidth ? a.strokeColor : undefined, width: a.strokeWidth, opacity: a.opacity, butt: true })
      }
    }
  })
  await each(objects.filter(a => a.link && !(a.type === 'textbox' && a.gone)), a => addLinks(pdf, page, map, a))
  return failed
}
const size = (a: ImageAnnotation) => ({ width: a.rect.width, height: a.rect.height })
