import { create } from 'zustand'
import { usePDFStore } from '../store'
import { readText } from '../edit/pageText'
import { sessionIdForName } from '../utils/sessions'
import { isNative, openLink } from '../native/host'
import { reveal, sendTo } from './reveal'
import type { ReadLine } from './order'

/** A place in the document that can be gone to: a page as the file has it, and how far down it. */
export interface Target { page: number; /** Where it is, in the page as it is shown */ y: number }
export interface Entry { title: string; depth: number; target: Target | null; url?: string }

// ── Where links and contents lead ───────────────────────────────────────────

const turnOf = (page: number) => usePDFStore.getState().pageInfos[page]?.rotation ?? 0

/** What a destination of the file means. Null when it leads nowhere, which happens. */
export async function targetOf(pdfDoc: any, dest: unknown): Promise<Target | null> {
  try {
    const to = typeof dest === 'string' ? await pdfDoc.getDestination(dest) : dest
    if (!Array.isArray(to)) return null
    const page = typeof to[0] === 'number' ? to[0] : await pdfDoc.getPageIndex(to[0])
    if (!(page >= 0 && page < pdfDoc.numPages)) return null
    const how = to[1]?.name, [x, top] = how === 'XYZ' ? [to[2], to[3]] : how === 'FitH' || how === 'FitBH' ? [0, to[2]] : how === 'FitR' ? [to[2], to[5]] : [0, null]
    if (typeof top !== 'number') return { page, y: 0 }
    const p = await pdfDoc.getPage(page + 1)
    const [, y] = p.getViewport({ scale: 1, rotation: (((p.rotate || 0) + turnOf(page)) % 360 + 360) % 360 }).convertToViewportPoint(x || 0, top)
    return { page, y: Math.max(0, y) }
  } catch { return null }
}

/** Where the reader was before the last jump, to go back there. */
export const useTrail = create<{ from: { page: number; top: number } | null }>()(() => ({ from: null }))
let forget = 0
export function goTo({ page, y }: Target) {
  const box = document.querySelector('.pdf-scroll-container'), { currentPage, pageOrder } = usePDFStore.getState()
  if (!box || !pageOrder.includes(page)) return
  if (page !== currentPage) {
    useTrail.setState({ from: { page: currentPage, top: box.scrollTop } })
    clearTimeout(forget)
    forget = window.setTimeout(() => useTrail.setState({ from: null }), 12_000)
  }
  reveal(page, { x: 0, y, width: 1, height: 1 }, 'top')
}
export function goBack() {
  const { from } = useTrail.getState()
  if (from) sendTo(from.top)
  useTrail.setState({ from: null })
}

export interface Link { rect: { x: number; y: number; width: number; height: number }; url?: string; dest?: unknown }
/** The links of a page, where they are on it as it is shown. */
export async function linksOn(pdfDoc: any, index: number): Promise<Link[]> {
  const page = await pdfDoc.getPage(index + 1)
  const view = page.getViewport({ scale: 1, rotation: (((page.rotate || 0) + turnOf(index)) % 360 + 360) % 360 })
  return (await page.getAnnotations({ intent: 'display' })).flatMap((a: any) => {
    // The address has passed pdf.js, which lets only web, mail and telephone through
    if (a.subtype !== 'Link' || !(a.url || a.dest)) return []
    const [x0, y0, x1, y1] = view.convertToViewportRectangle(a.rect)
    return [{ rect: { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) }, url: a.url, dest: a.dest }]
  })
}
export async function follow(link: Pick<Link, 'url' | 'dest'>) {
  if (link.url) return isNative ? openLink(link.url) : void window.open(link.url, '_blank', 'noopener')
  const to = await targetOf(usePDFStore.getState().pdfDoc, link.dest)
  if (to) goTo(to)
}

// ── Contents ────────────────────────────────────────────────────────────────

const own = new WeakMap<object, Promise<Entry[]>>()
/** The table of contents that the file carries. */
export function contentsOf(pdfDoc: any): Promise<Entry[]> {
  const done = own.get(pdfDoc)
  if (done) return done
  const read = (async () => {
    const out: Entry[] = []
    const walk = async (items: any[], depth: number) => {
      for (const i of items) {
        const title = String(i.title ?? '').replace(/\s+/g, ' ').trim()
        if (title && out.length < 3000) out.push({ title, depth, target: i.dest ? await targetOf(pdfDoc, i.dest) : null, url: i.url ?? undefined })
        if (i.items?.length && depth < 8) await walk(i.items, depth + 1)
      }
    }
    await walk(await pdfDoc.getOutline() ?? [], 0)
    return out
  })().catch(() => [])
  own.set(pdfDoc, read)
  return read
}

/** What the file itself calls a page. */
export interface PageName {
  /** Its number, when that is not simply which page it is: "V-101", "iv" */
  label?: string
  /** The line of the contents that begins with it. In a file put together from others, the name of the one it came from */
  title?: string
}
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const called = new WeakMap<object, Promise<PageName[]>>()
export function namesOf(pdfDoc: any): Promise<PageName[]> {
  const done = called.get(pdfDoc)
  if (done) return done
  const read = (async () => {
    const [labels, entries] = await Promise.all([pdfDoc.getPageLabels().catch(() => null) as Promise<string[] | null>, contentsOf(pdfDoc)])
    const best = new Map<number, Entry>(), heights = new Map<number, number>()
    for (const e of entries) {
      if (!e.target || (best.get(e.target.page)?.depth ?? Infinity) <= e.depth) continue
      const { page, y } = e.target
      if (!heights.has(page)) {
        const p = await pdfDoc.getPage(page + 1)
        heights.set(page, p.getViewport({ scale: 1, rotation: (((p.rotate || 0) + turnOf(page)) % 360 + 360) % 360 }).height)
      }
      // A heading further down is not what the page is called. At the very end is
      // the corner of a page that lies on its side, and no place for a heading
      const h = heights.get(page)!
      if (y <= h * .25 || y >= h * .98) best.set(page, e)
    }
    return Array.from({ length: pdfDoc.numPages }, (_, i): PageName => {
      const said = labels?.[i]?.trim(), label = said && !/^\d+$/.test(said) ? said : undefined, title = best.get(i)?.title
      return { label, title: title && plain(title) !== plain(label ?? '') ? title : undefined }
    })
  })().catch(() => [])
  called.set(pdfDoc, read)
  return read
}

const sizeOf = (l: ReadLine) => l.pieces.reduce((a, b) => b.width > a.width ? b : a).size
/** Read no further than this for headings. */
const PAGES = 300
const guessed = new WeakMap<object, Entry[]>()
/** Headings, by their size, for a file that has no contents of its own. */
export async function headingsOf(pdfDoc: any, still: () => boolean): Promise<Entry[] | null> {
  const done = guessed.get(pdfDoc)
  if (done) return done
  const all: Array<{ page: number; line: ReadLine; size: number }> = [], letters = new Map<number, number>()
  for (const page of usePDFStore.getState().pageOrder.slice(0, PAGES)) {
    const { lines } = await readText(pdfDoc, page)
    if (!still()) return null
    for (const line of lines) {
      const size = Math.round(sizeOf(line) * 2) / 2
      letters.set(size, (letters.get(size) ?? 0) + line.text.length)
      all.push({ page, line, size })
    }
  }
  // The size most of the document is written in
  const body = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
  const times = new Map<string, number>()
  for (const { line } of all) times.set(line.text, (times.get(line.text) ?? 0) + 1)
  const big = all.filter(({ line, size }) => size >= body * 1.18 && /\p{L}{2}/u.test(line.text) && line.text.length <= 100 && times.get(line.text)! < 3)
  const levels = [...new Set(big.map(b => b.size))].sort((a, b) => b - a)
  const out: Entry[] = []
  for (const { page, line, size } of big) {
    const before = out[out.length - 1], depth = Math.min(2, levels.indexOf(size))
    // A heading of two lines is one
    if (before && before.depth === depth && before.target!.page === page && line.rect.y - before.target!.y < line.rect.height * 1.6 && line.rect.y > before.target!.y && before.title.length < 90) before.title += ` ${line.text.trim()}`
    else out.push({ title: line.text.trim(), depth, target: { page, y: line.rect.y } })
  }
  const result = out.length > 1 && out.length < 600 ? out : []
  guessed.set(pdfDoc, result)
  return result
}

// ── Bookmarks ───────────────────────────────────────────────────────────────

export interface Bookmark { page: number; title: string }
const KEY = 'bookmarks'
const stored = (): Record<string, Bookmark[]> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '') } catch { return {} } }
/** The places the reader marked, in the documents of this device. */
export const useBookmarks = create<{ all: Record<string, Bookmark[]> }>()(() => ({ all: stored() }))
const NONE: Bookmark[] = []
export const myDoc = () => sessionIdForName(usePDFStore.getState().fileName)
export const useMine = () => { const id = usePDFStore(s => sessionIdForName(s.fileName)); return useBookmarks(s => s.all[id] ?? NONE) }
export function setBookmarks(list: Bookmark[], id = myDoc()) {
  const { [id]: _, ...rest } = useBookmarks.getState().all
  const all = list.length ? { ...rest, [id]: list } : rest
  useBookmarks.setState({ all })
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* full: they last until the app is closed */ }
}

/** Marks a page, under the name of what stands on it, or takes the mark off. */
export async function toggleBookmark(page = usePDFStore.getState().currentPage) {
  const id = myDoc(), mine = () => useBookmarks.getState().all[id] ?? NONE, { pdfDoc, pageOrder } = usePDFStore.getState()
  if (!pdfDoc) return
  if (mine().some(b => b.page === page)) return setBookmarks(mine().filter(b => b.page !== page), id)
  const [inside, { lines }] = await Promise.all([contentsOf(pdfDoc), readText(pdfDoc, page)])
  const largest = lines.length ? Math.max(...lines.map(sizeOf)) : 0
  const title = inside.find(e => e.target?.page === page)?.title ?? lines.find(l => sizeOf(l) > largest - 0.5 && /\p{L}{2}/u.test(l.text))?.text.trim()
  if (mine().some(b => b.page === page)) return
  setBookmarks([...mine(), { page, title: title ? title.slice(0, 80) : `דף ${pageOrder.indexOf(page) + 1}` }], id)
}
