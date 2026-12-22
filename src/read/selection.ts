import { create } from 'zustand'
import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import type { HighlightAnnotation, Point, Rect } from '../store/types'
import { union } from '../edit/geometry'
import { follow, noted, pageUnder, toPage } from '../edit/gestures'
import { known, readText } from '../edit/pageText'
import { boxesOf, edgeAt, gapAt, letterAt, lineAt, lineNear, wordAt } from './letters'
import type { ReadLine } from './order'

/** Between two letters of the document. */
interface Place { page: number; line: number; at: number }
interface Selected {
  /** In the order of reading */
  from: Place | null
  to: Place | null
  /** What is covered, page by page, and what it says */
  spans: Array<{ page: number; boxes: Rect[] }>
  text: string
  /** Made by a finger, which needs something to take hold of */
  grips: boolean
}
const NOTHING: Selected = { from: null, to: null, spans: [], text: '', grips: false }
/** The words of the document that are marked just now. */
export const useSelected = create<Selected>()(() => NOTHING)
export const marked = () => useSelected.getState().from !== null
export const unselect = () => { if (marked()) useSelected.setState(NOTHING) }

const doc = () => usePDFStore.getState().pdfDoc
const linesOf = (page: number) => known(doc(), page)?.lines ?? []

/** Words that were written anew, or covered over, are not there to be read any more. */
function hiddenOn(page: number): (l: ReadLine) => boolean {
  const over = useAnnotationsStore.getState().annotations.flatMap(a => a.pageIndex !== page ? []
    : a.type === 'textbox' && a.cover ? [a.cover.rect]
    : a.type === 'shape' && a.shape === 'rect' && a.strokeColor === 'transparent' && a.fillColor !== 'transparent' ? [a.rect] : [])
  return ({ rect: l }) => over.some(r => Math.abs(l.x + l.width / 2 - r.x - r.width / 2) < r.width / 2 && Math.abs(l.y + l.height / 2 - r.y - r.height / 2) < r.height / 2)
}

function before(a: Place, b: Place): boolean {
  if (a.page !== b.page) { const { pageOrder } = usePDFStore.getState(); return pageOrder.indexOf(a.page) < pageOrder.indexOf(b.page) }
  return a.line !== b.line ? a.line < b.line : a.at < b.at
}

/** The boxes and the words between two places of one page. */
function between(page: number, a: Place | null, b: Place | null): { boxes: Rect[]; text: string } {
  const lines = linesOf(page), hidden = hiddenOn(page), boxes: Rect[] = []
  let text = '', last: Rect | null = null
  for (let i = a?.line ?? 0; i <= (b?.line ?? lines.length - 1); i++) {
    const l = lines[i], start = i === a?.line ? a.at : 0, end = i === b?.line ? b.at : l.text.length
    if (start >= end || hidden(l)) continue
    // Side by side is a row of a table
    if (text) text += last && l.rect.y < last.y + last.height / 2 && last.y < l.rect.y + l.rect.height / 2 ? '\t' : '\n'
    text += l.text.slice(start, end).replace(/\s+/g, ' ').trim()
    boxes.push(...boxesOf(l, start, end))
    last = l.rect
  }
  return { boxes, text }
}

function show(from: Place, to: Place, grips = useSelected.getState().grips) {
  if (!before(from, to)) return unselect()
  const { pageOrder } = usePDFStore.getState(), spans: Selected['spans'] = [], said: string[] = []
  for (const page of pageOrder.slice(pageOrder.indexOf(from.page), pageOrder.indexOf(to.page) + 1)) {
    if (!known(doc(), page)) readText(doc(), page).then(() => { const s = useSelected.getState(); if (s.from === from && s.to === to) show(from, to) })
    const { boxes, text } = between(page, page === from.page ? from : null, page === to.page ? to : null)
    if (boxes.length) { spans.push({ page, boxes }); said.push(text) }
  }
  useSelected.setState({ from, to, spans, text: said.join('\n'), grips })
}

type Unit = 'letter' | 'word' | 'line'
/** The place, word or line at a point of a line. */
function unitAt(page: number, line: number, x: number, unit: Unit): [Place, Place] {
  const l = linesOf(page)[line], [a, b] = unit === 'word' ? wordAt(l.text, letterAt(l, x)) : unit === 'line' ? [0, l.text.length] : [gapAt(l, x), gapAt(l, x)]
  return [{ page, line, at: a }, { page, line, at: b }]
}
/** What is meant at a point of the window, wherever it is. */
function near(e: { clientX: number; clientY: number }, unit: Unit, start?: Place): [Place, Place] | null {
  let page = pageUnder(e)
  if (page === null) {
    let best = Infinity
    for (const el of document.querySelectorAll('.pdf-page-wrapper')) {
      const r = el.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - e.clientX, e.clientX - r.right, 0), Math.max(r.top - e.clientY, e.clientY - r.bottom, 0))
      if (d < best) { best = d; page = +el.id.slice(5) }
    }
  }
  if (page === null) return null
  const p = toPage(page, e), line = lineNear(linesOf(page), p, start?.page === page ? linesOf(page)[start.line] : undefined)
  return line < 0 ? null : unitAt(page, line, p.x, unit)
}

/** The line of text under the pointer, if it is on one. */
export function overText(e: { clientX: number; clientY: number }, page: number, slack = 0.15): number {
  const lines = linesOf(page), i = lineAt(lines, toPage(page, e), slack)
  return i >= 0 && hiddenOn(page)(lines[i]) ? -1 : i
}

/** From one word, letter or line, whichever way it goes on. */
function draw(e: PointerEvent, unit: Unit, [a, b]: [Place, Place], done?: (moved: boolean) => void, slop = 3) {
  follow(e, {
    scroll: true, slop,
    move: ev => { const to = near(ev, unit, a); if (to) show(before(to[0], a) ? to[0] : a, before(b, to[1]) ? to[1] : b) },
    end: moved => done?.(moved),
  })
}

let clicks = 0, last = { t: 0, x: 0, y: 0 }
/** The mouse went down on a line of text: once for letters, twice for words and three times for the line. */
export function selectDown(e: PointerEvent, page: number, line: number) {
  const { from, to } = useSelected.getState(), x = toPage(page, e).x
  clicks = e.timeStamp - last.t < 450 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 6 ? clicks % 3 + 1 : 1
  last = { t: e.timeStamp, x: e.clientX, y: e.clientY }
  const unit = (['letter', 'word', 'line'] as const)[clicks - 1]
  let at = unitAt(page, line, x, unit)
  if (e.shiftKey && from && to) { const [p] = at, start = before(p, from) ? to : from; show(before(p, start) ? p : start, before(p, start) ? start : p, false); at = [start, start] }
  else if (unit === 'letter') unselect()
  else show(...at, false)
  draw(e, unit, at)
}

let resting = false
/** A finger came down on the text, and if it rests there it takes the word. */
export function restDown(e: PointerEvent, page: number, line: number) {
  const x = toPage(page, e).x
  const off = () => { clearTimeout(wait); window.removeEventListener('pointermove', moved); for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, off); window.removeEventListener('pointerdown', off, true) }
  const moved = (ev: PointerEvent) => { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 9) off() }
  const wait = setTimeout(() => {
    off()
    noted()
    resting = true
    navigator.vibrate?.(8)
    const word = unitAt(page, line, x, 'word')
    show(...word, true)
    draw(e, 'word', word, undefined, 6)
    const up = () => { noted(); resting = false; for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, up) }
    for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, up)
  }, 400)
  window.addEventListener('pointermove', moved)
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, off)
  window.addEventListener('pointerdown', off, true)
}
/** The finger is marking, so the page must stay where it is. */
export const isResting = () => resting

/** One end of what is marked is pulled. */
export function gripDown(e: PointerEvent, end: 'from' | 'to') {
  const { from, to } = useSelected.getState()
  if (!from || !to) return
  const stays = end === 'from' ? to : from, moves = end === 'from' ? from : to, l = linesOf(moves.page)[moves.line]
  // The finger is under the line and not on it
  const p = toPage(moves.page, e), k = usePDFStore.getState().zoom
  const by: Point = { x: (edgeAt(l, moves.at, end === 'to') - p.x) * k, y: (l.rect.y + l.rect.height / 2 - p.y) * k }
  follow(e, {
    scroll: true, slop: 1,
    move: ev => {
      const at = near({ clientX: ev.clientX + by.x, clientY: ev.clientY + by.y }, 'letter', stays)?.[0]
      if (at && (before(at, stays) || before(stays, at))) show(before(at, stays) ? at : stays, before(at, stays) ? stays : at)
    },
    end: () => noted(),
  })
  noted()
}

/** Where the two ends of what is marked are on a page, for the finger. */
export function gripsOn(page: number, { from, to }: Pick<Selected, 'from' | 'to'>): Array<{ end: 'from' | 'to'; x: number; y: number; left: boolean }> {
  return ([['from', from], ['to', to]] as const).flatMap(([end, p]) => {
    const l = p?.page === page && linesOf(page)[p.line]
    return l ? [{ end, x: edgeAt(l, p.at, end === 'to'), y: l.rect.y + l.rect.height, left: (l.way === 'rtl') === (end === 'to') }] : []
  })
}

/** The boxes of the whole words between two points of a page, for the marking tools. Null where there is no text. */
export function wordsBetween(page: number, a: Point, b: Point): Rect[] | null {
  const lines = linesOf(page), start = lineAt(lines, a)
  if (start < 0) return null
  const first = unitAt(page, start, a.x, 'word'), last = unitAt(page, a === b ? start : lineNear(lines, b, lines[start]), b.x, 'word')
  return between(page, before(last[0], first[0]) ? last[0] : first[0], before(first[1], last[1]) ? last[1] : first[1]).boxes
}

/** All the text of the page. */
export function selectPage(page: number): boolean {
  const lines = linesOf(page)
  if (!lines.length) return false
  show({ page, line: 0, at: 0 }, { page, line: lines.length - 1, at: lines[lines.length - 1].text.length }, false)
  return true
}

export async function copySelected() {
  try {
    await navigator.clipboard.writeText(useSelected.getState().text)
    useUIStore.getState().addToast('הטקסט הועתק', 'success')
    unselect()
  } catch { useUIStore.getState().addToast('לא ניתן להעתיק כאן', 'error') }
}

/** Marks the words that are selected, the way the tool would. */
export function markSelected(type: HighlightAnnotation['type']) {
  const { spans } = useSelected.getState(), { pushHistory, addAnnotation } = useAnnotationsStore.getState()
  if (!spans.length) return
  const style = useUIStore.getState().styles[type === 'highlight' ? 'mark' : type]
  pushHistory()
  for (const { page, boxes } of spans) addAnnotation({ type, pageIndex: page, rect: union(boxes), quads: boxes, ...style } as Omit<HighlightAnnotation, 'id' | 'createdAt'>)
  unselect()
}

/** For as long as pages are shown. */
export function watchSelection(box: HTMLElement): () => void {
  const copy = (e: ClipboardEvent) => {
    const { text } = useSelected.getState()
    if (!text || (e.target as Element).closest?.('input, textarea')) return
    e.preventDefault()
    e.clipboardData!.setData('text/plain', text)
  }
  const still = (e: TouchEvent) => { if (resting && e.cancelable) e.preventDefault() }
  // Another tool, or pages that are not where they were
  const off = [
    useUIStore.subscribe((s, was) => { if (s.activeTool !== was.activeTool) unselect() }),
    usePDFStore.subscribe((s, was) => { if (s.pdfDoc !== was.pdfDoc || s.pageOrder !== was.pageOrder || s.pageInfos !== was.pageInfos) unselect() }),
  ]
  document.addEventListener('copy', copy)
  box.addEventListener('touchmove', still, { passive: false })
  return () => {
    off.forEach(f => f())
    document.removeEventListener('copy', copy)
    box.removeEventListener('touchmove', still)
    useSelected.setState(NOTHING)
  }
}
