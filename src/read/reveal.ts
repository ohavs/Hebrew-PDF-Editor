import { flushSync } from 'react-dom'
import { usePDFStore } from '../store'
import type { Rect } from '../store/types'
import { calm } from '../ui/motion'

let jumped = -Infinity
/** The page moved because it was sent somewhere, and not by the reader's hand. */
export const justJumped = () => performance.now() - jumped < 900

/** Brings a place on a page into sight, and leaves the view alone if it is there already. */
export function reveal(page: number, rect: Rect, to: 'middle' | 'top' = 'middle') {
  const box = document.querySelector<HTMLElement>('.pdf-scroll-container'), el = document.getElementById(`page-${page}`)
  if (!box || !el) return
  const { zoom, viewMode, currentPage, setCurrentPage } = usePDFStore.getState(), phone = document.documentElement.classList.contains('phone')
  // One page at a time: the others are not there to be scrolled to
  if (viewMode === 'single' && page !== currentPage) flushSync(() => setCurrentPage(page))
  const view = box.getBoundingClientRect(), p = el.getBoundingClientRect()
  const over = to === 'top' ? phone ? 92 : 16 : phone ? 150 : 24, under = phone ? 150 : 40
  const top = p.top + rect.y * zoom - view.top, bottom = top + rect.height * zoom
  const left = p.left + rect.x * zoom - view.left, right = left + rect.width * zoom
  const y = to === 'middle' && top >= over && bottom <= view.height - under ? 0 : top - (to === 'top' ? over : Math.max(over, view.height * 0.35))
  const x = to === 'top' ? 0 : left < 8 ? left - 24 : right > view.width - 8 ? Math.min(left - 24, right - view.width + 24) : 0
  // Far away there is nothing to see on the way
  if (!x && !y) return
  jumped = performance.now()
  box.scrollBy({ left: x, top: y, behavior: calm() || Math.abs(y) > view.height * 1.5 ? 'auto' : 'smooth' })
}

/** Back to where the view was. */
export function sendTo(top: number) {
  jumped = performance.now()
  document.querySelector('.pdf-scroll-container')?.scrollTo({ top })
}

/** How far down the window the reader's eye is: near the top, and at the end of the document, where nothing more can come up, at the bottom. */
export function eyeLine(box: HTMLElement): number {
  const high = box.clientHeight, left = Math.min(1, (box.scrollHeight - box.scrollTop - high) / (high * 0.7))
  return box.getBoundingClientRect().top + high * (1 - 0.7 * left)
}
