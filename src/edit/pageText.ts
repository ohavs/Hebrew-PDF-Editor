import { usePDFStore } from '../store'
import { inOrder, readLine, wayOfPage, type ReadLine } from '../read/order'
import { once } from '../read/once'
import { groupIntoLines, pageRuns, type PageRuns } from '../utils/textEdit'

/** What is printed on a page, and its lines in the order they are read. */
export interface Read { raw: PageRuns; lines: ReadLine[] }
const pages = new WeakMap<object, Map<number, Read | Promise<Read>>>()
const kept = (pdfDoc: object) => pages.get(pdfDoc) ?? pages.set(pdfDoc, new Map()).get(pdfDoc)!
/** An open document whose file has more words by now than when it was opened: they are read from here */
const newer = new WeakMap<object, object>()
export const newest = (pdfDoc: any): any => newer.get(pdfDoc) ?? pdfDoc
export function hasMoreText(pdfDoc: object, now: any) {
  const old = newer.get(pdfDoc) as any
  newer.set(pdfDoc, now)
  pages.delete(pdfDoc)
  old?.loadingTask.destroy()
  usePDFStore.setState(s => ({ texts: s.texts + 1 }))
}
/** A page that was turned here has its words elsewhere. */
const turnOf = (page: number) => ((usePDFStore.getState().pageInfos[page]?.rotation ?? 0) % 360 + 360) % 360
const keyOf = (page: number) => page * 360 + turnOf(page)

/** The text of the page, if it was read already. */
export const known = (pdfDoc: object | null, page: number): Read | null => {
  const got = pdfDoc && kept(pdfDoc).get(keyOf(page))
  return got && !(got instanceof Promise) ? got : null
}

export function readText(pdfDoc: object, page: number): Promise<Read> {
  const all = kept(pdfDoc), key = keyOf(page), got = all.get(key)
  if (got) return Promise.resolve(got)
  const reading = pageRuns(newest(pdfDoc), page, turnOf(page)).catch(() => ({ runs: [], painted: 0 }))
    .then(({ runs, painted }) => {
      const { runs: own, thick } = once(runs), raw = { runs: own, painted }
      for (const r of thick) r.thick = true
      const way = wayOfPage(raw.runs), got = { raw, lines: raw.runs.length ? inOrder(groupIntoLines(raw.runs).map(l => readLine(l, way))) : [] }
      all.set(key, got)
      return got
    })
  all.set(key, reading)
  return reading
}
