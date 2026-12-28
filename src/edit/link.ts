import { PDFString, type PDFDocument, type PDFPage } from 'pdf-lib'
import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import type { Annotation, HighlightAnnotation, Rect } from '../store/types'
import type { Mapper } from './bake'
import { bounds, union } from './geometry'
import { unselect, useSelected } from '../read/selection'

/*
 * Where an object leads when it is pressed in the saved file: an address, or
 * "page:" and the page as the file numbers it, which holds when pages move.
 */
const PAGE = 'page:'

/** What was typed, as an address. Null when it is none. */
export function linkFrom(typed: string, pageOrder: number[]): string | null {
  const text = typed.trim(), page = /^(?:דף|עמוד)?\s*(\d{1,5})$/.exec(text)
  if (page) return pageOrder[+page[1] - 1] === undefined ? null : PAGE + pageOrder[+page[1] - 1]
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(text)) return `mailto:${text}`
  if (/^\+?[\d\-() ]+$/.test(text) && text.replace(/\D/g, '').length >= 7) return `tel:${text.replace(/[^\d+]/g, '')}`
  const full = /^(https?|mailto|tel):/i.test(text) ? text : /^[^\s:]+\.[^\s:]{2,}/.test(text) ? `https://${text}` : ''
  try { return full && !/\s/.test(full) ? new URL(full).href : null } catch { return null }
}
/** The same place in a document whose pages have other numbers: `to` gives the new one, or -1 for a page that is gone. */
export const movedLink = (link: string, to: (page: number) => number) => link.startsWith(PAGE) ? PAGE + to(+link.slice(PAGE.length)) : link
/** An address the way people write it. */
export function linkText(link: string, pageOrder: number[]): string {
  if (link.startsWith(PAGE)) { const at = pageOrder.indexOf(+link.slice(PAGE.length)); return at < 0 ? 'דף שנמחק' : `דף ${at + 1}` }
  try { return decodeURI(link).replace(/^(mailto:|tel:|https?:\/\/)/, '').replace(/\/$/, '') } catch { return link }
}

/** Asks where to. Null for whoever changed their mind. */
export async function askLink(now = ''): Promise<string | null> {
  const { pageOrder } = usePDFStore.getState()
  for (let value = now && linkText(now, pageOrder), hint = ''; ; hint = 'זו לא כתובת, מייל, טלפון או מספר של דף במסמך') {
    const said = await useUIStore.getState().promptText({ title: 'לאן הקישור מוביל?', value, hint, note: 'אתר, מייל, טלפון, או מספר של דף במסמך', confirmLabel: 'שמירה' })
    if (said === null) return null
    const link = linkFrom(said, pageOrder)
    if (link) return link
    value = said
  }
}

/** The words that are selected lead somewhere: a blue line under them, as everywhere. */
export async function linkSelected() {
  const { spans, text } = useSelected.getState()
  if (!spans.length) return
  // What is marked may be the address itself
  const link = await askLink(linkFrom(text, []) ?? '')
  if (!link) return
  const { pushHistory, addAnnotation } = useAnnotationsStore.getState()
  pushHistory()
  for (const { page, boxes } of spans)
    addAnnotation({ type: 'underline', pageIndex: page, rect: union(boxes), quads: boxes, color: '#1d4ed8', opacity: 1, link } as Omit<HighlightAnnotation, 'id' | 'createdAt'>)
  unselect()
}

/** Writes it as a link of the file, one for each line of words. */
export function addLinks(pdf: PDFDocument, page: PDFPage, map: Mapper, a: Annotation) {
  const link = a.link!, { context } = pdf, to = link.startsWith(PAGE) ? pdf.getPages()[+link.slice(PAGE.length)] : null
  if (link.startsWith(PAGE) && !to) return
  const lines: Rect[] = 'quads' in a && a.quads ? a.quads : [bounds(a)]
  for (const r of lines) {
    const p = map.point(r), q = map.point({ x: r.x + r.width, y: r.y + r.height })
    page.node.addAnnot(context.register(context.obj({
      Type: 'Annot', Subtype: 'Link', F: 4, Border: [0, 0, 0], P: page.ref,
      Rect: [Math.min(p.x, q.x), Math.min(p.y, q.y), Math.max(p.x, q.x), Math.max(p.y, q.y)],
      ...(to ? { Dest: [to.ref, 'Fit'] } : { A: { S: 'URI', URI: PDFString.of(link) } }),
    })))
  }
}
