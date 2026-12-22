import {
  closePath, concatTransformationMatrix, drawObject, fill, lineTo, moveTo, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFObjectCopier, PDFRef, popGraphicsState,
  pushGraphicsState, rectangle, setFillingRgbColor, setLineCap, setLineJoin, setLineWidth, setStrokingRgbColor, stroke,
  type PDFDocument, type PDFOperator, type PDFPage,
} from 'pdf-lib'
import type { FormField, Rect } from '../store/types'
import { drawPath, drawPicture, embedCanvas, rgb, type Mapper } from '../edit/bake'
import { ellipsePath } from '../edit/geometry'
import { needFont } from '../edit/text'
import { look, pictureOfAnswer, upright } from './look'
import { changed } from './read'

const N = PDFName.of
/** pdf.js calls the object `12 0` "12R", and `12 3` "12R3". */
const refOf = (id = '') => { const m = /^(\d+)R(\d*)$/.exec(id); return m && PDFRef.of(+m[1], +(m[2] || 0)) }

/** The dictionary that holds a field's value: the widget, or what it is a part of. */
function fieldOf(widget: PDFDict): PDFDict {
  let at = widget
  for (let i = 0; i < 20 && !at.has(N('T')); i++) { const up = at.lookup(N('Parent')); if (!(up instanceof PDFDict)) break; at = up }
  return at
}

/**
 * Writes the answers into the form itself, as other programs do, so that it can
 * go on being filled in. Each one is given its drawing: most readers have no
 * font to write Hebrew in a field with.
 */
export async function writeAnswers(pdf: PDFDocument, fields: FormField[], pages: PDFPage[], mapOf: (page: number) => Mapper): Promise<number> {
  const form = pdf.catalog.lookup(N('AcroForm'))
  // Readers were asked to draw the answers themselves. They no longer are, so all of them need a drawing
  const bare = form instanceof PDFDict && String(form.lookup(N('NeedAppearances'))) === 'true'
  let failed = 0, wrote = false
  for (const f of fields) {
    const page = pages[f.pageIndex]
    if (!page) continue
    const ref = refOf(f.pdfFieldRef), found = ref && pdf.context.lookup(ref)
    const widget = found instanceof PDFDict ? found : null
    if (!changed(f) && !(widget && bare && f.value && !widget.has(N('AP')))) continue
    try {
      const map = mapOf(f.pageIndex)
      if (!widget) { if (f.value) await onPage(pdf, page, map, f); continue }
      wrote = true
      if (f.type === 'checkbox' || f.type === 'radio') tick(pdf, page, map, widget, f)
      else await answer(pdf, page, map, widget, f)
    } catch (e) { console.error('answer not written', f.name, e); failed++ }
  }
  if (wrote && form instanceof PDFDict) { form.delete(N('NeedAppearances')); form.delete(N('XFA')) }
  return failed
}

/** The field's place in the file. */
function place(widget: PDFDict): [number, number, number, number] {
  const r = (widget.lookup(N('Rect')) as PDFArray).asArray().map(n => (widget.context.lookup(n) as PDFNumber).asNumber())
  return [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]
}

/** What the form itself draws around and behind an answer. */
function setting(f: FormField, map: Mapper, [x1, y1, x2, y2]: number[]): PDFOperator[] {
  const e = f.edge, ops: PDFOperator[] = [], w = e?.width ?? 0
  if (e?.fill) ops.push(setFillingRgbColor(...rgb(e.fill)), rectangle(x1, y1, x2 - x1, y2 - y1), fill())
  if (e?.color && w) {
    ops.push(setStrokingRgbColor(...rgb(e.color)), setLineWidth(w), rectangle(x1 + w / 2, y1 + w / 2, x2 - x1 - w, y2 - y1 - w), stroke())
    // Between the cells, whichever way the field is turned
    const b = upright(f), t = (f.turn ?? 0) * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t)
    const at = (dx: number, dy: number) => map.point({ x: b.x + b.width / 2 + dx * cos - dy * sin, y: b.y + b.height / 2 + dx * sin + dy * cos })
    for (let i = 1; i < (f.cells ?? 0); i++) {
      const dx = b.width * (i / f.cells! - 0.5), p = at(dx, -b.height / 2), q = at(dx, b.height / 2)
      ops.push(moveTo(p.x, p.y), lineTo(q.x, q.y), stroke())
    }
  }
  return ops
}

async function answer(pdf: PDFDocument, page: PDFPage, map: Mapper, widget: PDFDict, f: FormField) {
  const { context } = pdf, field = fieldOf(widget), said = String(f.value ?? '')
  const at = f.type === 'dropdown' ? f.options?.indexOf(said) ?? -1 : -1
  field.set(N('V'), PDFHexString.fromText(at >= 0 ? f.exports?.[at] ?? said : said))
  field.delete(N('RV'))
  field.delete(N('I'))
  const box = place(widget), ops = [pushGraphicsState(), ...setting(f, map, box)], resources: Record<string, any> = {}
  if (said.trim()) {
    await needFont(look(f).text)
    const img = await embedCanvas(pdf, pictureOfAnswer(f))
    // The square the picture fills, laid over the field as it is seen
    const r = upright(f), c = map.point({ x: r.x + r.width / 2, y: r.y + r.height / 2 }), a = (map.turn - (f.turn ?? 0)) * Math.PI / 180
    const cos = Math.cos(a), sin = Math.sin(a), w = r.width, h = r.height
    ops.push(concatTransformationMatrix(w * cos, w * sin, -h * sin, h * cos, c.x - (w * cos - h * sin) / 2, c.y - (w * sin + h * cos) / 2), drawObject('A'))
    resources.XObject = { A: img.ref }
  }
  const look_ = context.formXObject([...ops, popGraphicsState()], { BBox: box, Resources: resources })
  widget.set(N('AP'), context.obj({ N: context.register(look_) }))
  widget.delete(N('AS'))
}

function tick(pdf: PDFDocument, page: PDFPage, map: Mapper, widget: PDFDict, f: FormField) {
  const { context } = pdf, field = fieldOf(widget), on = N(f.on || 'On'), off = N('Off')
  const looks = widget.lookup(N('AP')), drawn = looks instanceof PDFDict ? looks.lookup(N('N')) : null
  // Forms bring their own drawing of a tick; the few that do not get the one on the screen
  if (!(drawn instanceof PDFDict && drawn.has(on))) {
    const box = place(widget), empty = [pushGraphicsState(), ...setting(f, map, box)], own = { BBox: box, Resources: {} }
    const N_ = context.obj({}) as PDFDict
    N_.set(on, context.register(context.formXObject([...empty, ...tickIn(map, f), popGraphicsState()], own)))
    N_.set(off, context.register(context.formXObject([...empty, popGraphicsState()], own)))
    widget.set(N('AP'), context.obj({ N: N_ }))
  }
  widget.set(N('AS'), f.value ? on : off)
  if (f.value) field.set(N('V'), on)
  // Another of the same group may have been chosen, and has said so
  else if (String(field.lookup(N('V'))) === String(on)) field.set(N('V'), off)
}

/** Where a tick lies in its box: a square in its middle. */
export function tickBox(f: FormField): Rect {
  const side = Math.min(f.rect.width, f.rect.height) * 0.86
  return { x: f.rect.x + (f.rect.width - side) / 2, y: f.rect.y + (f.rect.height - side) / 2, width: side, height: side }
}
const TICK = [[4.5, 12.8], [9.8, 18.2], [19.8, 6.2]]
function tickIn(map: Mapper, f: FormField): PDFOperator[] {
  const b = tickBox(f), at = (x: number, y: number) => map.point({ x: b.x + b.width * x / 24, y: b.y + b.height * y / 24 })
  if (f.type === 'radio') {
    const round = Array.from({ length: 24 }, (_, i) => at(12 + 6 * Math.cos(i * Math.PI / 12), 12 + 6 * Math.sin(i * Math.PI / 12)))
    return [setFillingRgbColor(0, 0, 0), ...round.map((p, i) => (i ? lineTo : moveTo)(p.x, p.y)), closePath(), fill()]
  }
  return [setStrokingRgbColor(0, 0, 0), setLineWidth(b.width * 0.11), setLineCap(1), setLineJoin(1), ...TICK.map(([x, y], i) => { const p = at(x, y); return (i ? lineTo : moveTo)(p.x, p.y) }), stroke()]
}

/** The field itself is not to be found, so what was written goes on the page. */
async function onPage(pdf: PDFDocument, page: PDFPage, map: Mapper, f: FormField) {
  if (f.type === 'radio') { const b = tickBox(f); return drawPath(page, map, ellipsePath({ x: b.x + b.width / 4, y: b.y + b.height / 4, width: b.width / 2, height: b.height / 2 }), { fill: '#000000' }) }
  if (f.type === 'checkbox') {
    const b = tickBox(f), path = TICK.map(([x, y], i) => [i ? 'L' : 'M', { x: b.x + b.width * x / 24, y: b.y + b.height * y / 24 }] as any)
    return drawPath(page, map, path, { stroke: '#000000', width: b.width * 0.11 })
  }
  await needFont(look(f).text)
  drawPicture(page, map, await embedCanvas(pdf, pictureOfAnswer(f)), upright(f), f.turn ?? 0)
}

/** Pages copied to a new document bring their fields, but not the form they belong to. */
export function carryForm(from: PDFDocument, to: PDFDocument) {
  const form = from.catalog.lookup(N('AcroForm'))
  if (!(form instanceof PDFDict) || to.catalog.has(N('AcroForm'))) return
  const tops = new Set<PDFRef>()
  for (const page of to.getPages()) {
    const annots = page.node.Annots()
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      let ref: unknown = annots!.get(i), at: unknown = to.context.lookup(ref as PDFRef)
      if (!(at instanceof PDFDict) || String(at.lookup(N('Subtype'))) !== '/Widget') continue
      for (let k = 0; k < 20; k++) {
        const up = (at as PDFDict).get(N('Parent')), next = to.context.lookup(up)
        if (!(up instanceof PDFRef) || !(next instanceof PDFDict)) break
        ref = up; at = next
      }
      if (ref instanceof PDFRef) tops.add(ref)
    }
  }
  if (!tops.size) return
  const copy = PDFObjectCopier.for(from.context, to.context), made = to.context.obj({ Fields: [...tops] }) as PDFDict
  for (const key of ['DR', 'DA', 'Q', 'NeedAppearances']) { const v = form.get(N(key)); if (v) made.set(N(key), copy.copy(v)) }
  to.catalog.set(N('AcroForm'), to.context.register(made))
}
