import { flushSync } from 'react-dom'
import { create } from 'zustand'
import { usePDFStore } from '../store'
import type { ViewMode } from '../store/types'
import { known, readText } from '../edit/pageText'
import { calm } from '../ui/motion'
import { computeFitZoom, SPREAD_GAP } from '../utils/fitZoom'

/** How the document is shown to the eye. Never touches the file. */
export type Paper = 'white' | 'warm' | 'night'
interface Display {
  paper: Paper
  /** With two pages: the first by itself, as in a bound book */
  cover: boolean
  /** Of the text without the page, in points of the screen */
  letters: number
}
const KEY = 'display'
const kept = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '') } catch { return {} } })() as Partial<Display & { view: ViewMode }>
export const useDisplay = create<Display & { text: boolean }>()(() => ({ paper: kept.paper ?? 'white', cover: kept.cover ?? false, letters: kept.letters ?? 19, text: false }))
if (kept.view) usePDFStore.setState({ viewMode: kept.view })
const keep = () => { const { paper, cover, letters } = useDisplay.getState(); try { localStorage.setItem(KEY, JSON.stringify({ paper, cover, letters, view: usePDFStore.getState().viewMode })) } catch { /* only a habit */ } }
export function setDisplay(change: Partial<Display>) { useDisplay.setState(change); keep() }

export function setView(view: ViewMode) {
  const { viewMode, setViewMode, zoom, setZoom } = usePDFStore.getState()
  if (view === viewMode) return
  setViewMode(view)
  keep()
  if (document.documentElement.classList.contains('phone')) return
  // Two pages are twice as wide, and one page alone is seen whole
  const fit = computeFitZoom(view === 'single' ? 'page' : 'width')
  if (fit) setZoom(view === 'two-page' ? Math.min(zoom, fit) : view === 'single' ? fit : Math.min(1, fit))
}

/** The pages that are shown side by side. */
export function spreads(order: number[], view: ViewMode, cover: boolean): number[][] {
  if (view !== 'two-page') return order.map(p => [p])
  const out: number[][] = cover && order.length ? [[order[0]]] : []
  for (let i = out.length; i < order.length; i += 2) out.push(order.slice(i, i + 2))
  return out
}

/** The next page, or the one before, as they are ordered now. */
export function turnPage(by: 1 | -1): boolean {
  const { pageOrder, currentPage, setCurrentPage, viewMode } = usePDFStore.getState()
  const all = spreads(pageOrder, viewMode, useDisplay.getState().cover), at = all.findIndex(s => s.includes(currentPage)), next = all[at + by]
  if (at < 0 || !next) return false
  setCurrentPage(next[0])
  return true
}

/** Whether the document is read from the right. Hebrew, until its text says otherwise. */
export function readsFromRight(): boolean {
  const { pdfDoc, currentPage } = usePDFStore.getState(), lines = known(pdfDoc, currentPage)?.lines ?? []
  return !lines.length || lines.filter(l => l.way === 'rtl').length * 2 >= lines.length
}

/** As large as the words of the page allow, with its margins out of sight. */
export async function fitToText() {
  const { pdfDoc, currentPage, viewMode, setZoom, pageOrder } = usePDFStore.getState(), box = document.querySelector<HTMLElement>('.pdf-scroll-container')
  if (!pdfDoc || !box) return
  // The pages near this one too, so that the next does not begin off the screen
  const at = pageOrder.indexOf(currentPage), pages = viewMode === 'two-page' ? spreads(pageOrder, viewMode, useDisplay.getState().cover).find(s => s.includes(currentPage))! : pageOrder.slice(Math.max(0, at - 1), at + 3)
  const all = await Promise.all(pages.map(p => readText(pdfDoc, p)))
  const lines = all.flatMap(r => r.lines)
  if (!lines.length) { const fit = computeFitZoom('width'); if (fit) setZoom(fit); return }
  const from = Math.min(...lines.map(l => l.rect.x)), to = Math.max(...lines.map(l => l.rect.x + l.rect.width))
  const first = document.getElementById(`page-${currentPage}`)!, was = (first.getBoundingClientRect().top - box.getBoundingClientRect().top) / usePDFStore.getState().zoom
  const pagesBox = getComputedStyle(box.querySelector('.pdf-pages-container')!), free = box.clientWidth - parseFloat(pagesBox.paddingLeft) - parseFloat(pagesBox.paddingRight)
  const wide = viewMode === 'two-page' ? usePDFStore.getState().pageInfos[pages[0]].width + SPREAD_GAP + to - from : to - from
  flushSync(() => setZoom(Math.min(3, free / (wide + 24))))
  const { zoom } = usePDFStore.getState(), page = first.getBoundingClientRect(), view = box.getBoundingClientRect()
  box.scrollTop += page.top - view.top - was * zoom
  if (viewMode !== 'two-page') box.scrollLeft += page.left + (from + to) / 2 * zoom - (view.left + free / 2 + parseFloat(pagesBox.paddingLeft))
}

/** One page at a time: a wheel that has come to the end of the page, or a finger across it, turns it. */
export function pageTurning(box: HTMLElement): () => void {
  const single = () => usePDFStore.getState().viewMode === 'single'
  let still = 0, sum = 0
  const wheel = (e: WheelEvent) => {
    if (!single() || e.ctrlKey || e.metaKey) return
    const by = Math.sign(e.deltaY) as 1 | -1, room = by > 0 ? box.scrollHeight - box.scrollTop - box.clientHeight : box.scrollTop
    if (!by || room > 2) { sum = 0; still = e.timeStamp + 250; return }
    e.preventDefault()
    // What is left of the last push does not turn another page
    if (e.timeStamp < still) { if (Math.abs(e.deltaY) > 20) still = Math.max(still, e.timeStamp + 60); return }
    sum = Math.sign(sum) === by ? sum + e.deltaY : e.deltaY
    if (Math.abs(sum) < 60) return
    sum = 0
    still = e.timeStamp + 380
    if (turnPage(by) && by < 0) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight })
  }
  let start: { x: number; y: number; t: number } | null = null
  const down = (e: TouchEvent) => { start = single() && e.touches.length === 1 && box.scrollWidth <= box.clientWidth + 1 && !(e.target as Element).closest('[data-object], [data-grip], input, textarea') ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp } : null }
  const up = (e: TouchEvent) => {
    if (!start || e.touches.length) return
    const dx = e.changedTouches[0].clientX - start.x, dy = e.changedTouches[0].clientY - start.y, quick = e.timeStamp - start.t < 600
    start = null
    if (quick && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.8) turnPage(dx > 0 === readsFromRight() ? 1 : -1)
  }
  box.addEventListener('wheel', wheel, { passive: false })
  box.addEventListener('touchstart', down, { passive: true })
  box.addEventListener('touchend', up)
  return () => { box.removeEventListener('wheel', wheel); box.removeEventListener('touchstart', down); box.removeEventListener('touchend', up) }
}

/** The page comes in from the side it was on. */
export function slideIn(el: Element | null, forward: boolean) {
  if (!el || calm()) return
  const from = forward === readsFromRight() ? -1 : 1
  el.animate([{ transform: `translateX(${from * 36}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' })
}
