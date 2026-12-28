import { flushSync } from 'react-dom'
import { useAnnotationsStore, tellFull, usePDFStore, useUIStore } from '../store'
import type { Annotation, HighlightAnnotation, Point, Rect, ShapeAnnotation, SignatureAnnotation, StampAnnotation, StickyAnnotation, TextBoxAnnotation } from '../store/types'
import { computeSnap, SNAP_TOLERANCE } from '../utils/snapping'
import { lineAtPoint, type PageRuns } from '../utils/textEdit'
import { around, bounds, centre, ends, erased, fitted, frame, isLoose, moved, overlap, PIN, rectOf, stretch, thin, turn, turnOf, union, type Handle } from './geometry'
import { boxFor, dress, explain } from './existing'
import { known, readText } from './pageText'
import { gripDown, marked, overText, restDown, selectDown, unselect, wordsBetween } from '../read/selection'
import { fingerMoves, isHand } from './pen'
import { edit, useEdit } from './state'
import { caretAt, layout, settled, styleOf } from './text'
import { stampSize } from './stamp'

/**
 * Everything the pointer does on the pages, for mouse, pen and finger alike.
 * One listener on the scroller hears it all; nothing here draws.
 */
const doc = useAnnotationsStore.getState
const ui = useUIStore.getState
const pdf = usePDFStore.getState

export const scroller = () => document.querySelector<HTMLElement>('.pdf-scroll-container')!
const pageBox = (page: number) => document.getElementById(`page-${page}`)?.getBoundingClientRect()
const sizeOf = (page: number) => { const i = pdf().pageInfos[page]; return { width: i?.width ?? 595, height: i?.height ?? 842 } }

type Spot = { clientX: number; clientY: number }
/** A place on the screen as a place on the paper. */
export function toPage(page: number, e: Spot): Point {
  const r = pageBox(page)!, zoom = pdf().zoom
  return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }
}
const within = (page: number, p: Point): Point => {
  const { width, height } = sizeOf(page)
  return { x: Math.max(0, Math.min(width, p.x)), y: Math.max(0, Math.min(height, p.y)) }
}
export function pageUnder(e: Spot): number | null {
  for (const el of scroller()?.querySelectorAll<HTMLElement>('[id^="page-"]') ?? []) {
    const r = el.getBoundingClientRect()
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return +el.id.slice(5)
  }
  return null
}

// A tap that did something here is not a tap on the page
let used = 0
export const tapWasUsed = () => performance.now() - used < 400
export const noted = () => { used = performance.now() }

let stopCurrent: (() => void) | null = null
/** Escape, a second finger, a tool chosen meanwhile. */
export const cancelGesture = () => { const on = !!stopCurrent; stopCurrent?.(); return on }

/** Follows one pointer from the press to the release. */
export function follow(e: PointerEvent, { slop = 3, scroll = false, start, each, move, end, cancel }: {
  slop?: number
  /** Going near the edge of the window scrolls on */
  scroll?: boolean
  start?: (e: PointerEvent) => void
  /** Every single reading, for ink */
  each?: (e: PointerEvent) => void
  /** Once a frame at most */
  move?: (e: PointerEvent) => void
  end?: (moved: boolean, e: PointerEvent) => void
  cancel?: () => void
}) {
  stopCurrent?.()
  const box = scroller(), id = e.pointerId
  let last = e, going = false, frame = 0
  const tick = () => {
    frame = 0
    if (scroll) {
      const r = box.getBoundingClientRect(), edge = 36
      const by = last.clientY < r.top + edge ? last.clientY - r.top - edge : last.clientY > r.bottom - edge ? last.clientY - r.bottom + edge : 0
      if (by) { const was = box.scrollTop; box.scrollTop += Math.max(-24, Math.min(24, by / 2)); if (box.scrollTop !== was) frame = requestAnimationFrame(tick) }
    }
    move?.(last)
  }
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return
    last = ev
    if (!going) {
      if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < slop) return
      going = true
      try { box.setPointerCapture(id) } catch { /* it is gone already */ }
      edit({ busy: true })
      start?.(ev)
    }
    each?.(ev)
    if (!frame) frame = requestAnimationFrame(tick)
  }
  // Left to the browser, a quick stroke ends in a fling, and that swallows the next tap
  const ours = (ev: TouchEvent) => { if (going && ev.cancelable) ev.preventDefault() }
  const stop = () => {
    stopCurrent = null
    cancelAnimationFrame(frame)
    window.removeEventListener('touchmove', ours)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onAway)
    window.removeEventListener('pointerdown', onSecond, true)
    if (going) edit({ busy: false, guides: null, badge: null })
  }
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return
    if (going) { cancelAnimationFrame(frame); move?.(ev); noted() }
    stop()
    end?.(going, ev)
  }
  const abort = () => { stop(); if (going) noted(); cancel?.() }
  const onAway = (ev: PointerEvent) => { if (ev.pointerId === id) abort() }
  // Under a pen it is the hand that holds it
  const onSecond = (ev: PointerEvent) => { if (ev.pointerType === 'touch' && e.pointerType !== 'pen' && ev.pointerId !== id) abort() }
  window.addEventListener('touchmove', ours, { passive: false })
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onAway)
  window.addEventListener('pointerdown', onSecond, true)
  stopCurrent = abort
}

/**
 * Pressed and let go in place. A finger that moves scrolls the page instead. For
 * a finger this waits for the click: only then may the keyboard come up, and
 * nothing afterwards takes the focus away again.
 */
function onTap(e: PointerEvent, run: (at: Spot) => void) {
  if (e.pointerType === 'mouse') return follow(e, { end: (moved, ev) => { if (!moved) { noted(); run(ev) } } })
  const box = scroller()
  const off = () => { box.removeEventListener('click', go, true); window.removeEventListener('pointercancel', off); window.removeEventListener('pointerdown', off, true); clearTimeout(late) }
  const go = (c: MouseEvent) => {
    off()
    if (Math.hypot(c.clientX - e.clientX, c.clientY - e.clientY) > 12) return
    noted()
    run(c)
  }
  const late = setTimeout(off, 900)
  box.addEventListener('click', go, true)
  window.addEventListener('pointercancel', off)
  window.addEventListener('pointerdown', off, true)
}

const find = (id: string | null) => doc().annotations.find(a => a.id === id)

// ── Typing ──────────────────────────────────────────────────────────────────

/** Opens a text box for typing, with the caret at `at` of the page if given. */
export function type(id: string, at?: Point, fresh = false) {
  const a = find(id)
  if (a?.type !== 'textbox') return
  const p = at && turn(at, centre(a.rect), -turnOf(a))
  // At once, while the press still counts as the user's: phones refuse the keyboard later
  flushSync(() => {
    doc().select([id])
    edit({ typing: id, fresh: fresh ? id : null, was: fresh && a.cover ? a.content : null, caret: p ? caretAt(a, { x: p.x - a.rect.x, y: p.y - a.rect.y }) : null })
  })
}

/** Takes back something that was only just made, as if it had never been. */
export function neverWas(id: string) {
  doc().deleteAnnotation(id)
  useAnnotationsStore.setState(s => {
    const first = s.past.findIndex(h => h.annotations.some(a => a.id === id))
    return { past: s.past.slice(0, (first < 0 ? s.past.length : first) - 1) }
  })
}

/** Ends the typing. A box left empty goes. */
export function stopTyping(): boolean {
  const { typing, fresh, was } = useEdit.getState()
  if (!typing) return false
  edit({ typing: null, caret: null, fresh: null, was: null })
  const a = find(typing)
  if (a?.type !== 'textbox') return true
  const untouched = was !== null && a.content === was && !doc().past.some(h => h.annotations.some(b => b.id === typing))
  if (untouched) neverWas(typing)
  else if (!a.content.trim()) {
    // Text of the page that was erased stays hidden
    if (a.cover) { doc().change({ [a.id]: { gone: true, content: '' } }); doc().select([]) }
    else if (fresh === typing) neverWas(typing)
    else doc().deleteAnnotation(a.id)
  }
  // It was said while it was written, and may have gone unseen
  if (a.flow) tellFull(a.pageIndex)
  return true
}

/** The page's own text. */
function existingDown(e: PointerEvent, page: number) {
  const pdfDoc = pdf().pdfDoc
  const open = (at: Point, raw: PageRuns) => {
    const hit = lineAtPoint(raw, at)
    if (hit.kind !== 'line') return void explain(page, at, hit.kind)
    doc().pushHistory()
    const id = doc().addAnnotation(boxFor(page, hit.line))
    type(id, at, true)
    dress(id, page, hit.line)
  }
  onTap(e, spot => {
    const at = toPage(page, spot), read = known(pdfDoc, page)
    if (read) open(at, read.raw)
    else readText(pdfDoc, page).then(r => open(at, r.raw))
  })
}

function textDown(e: PointerEvent, page: number, hit: string | null, chosen: boolean) {
  if (hit) {
    // Pressed, it is written in; held and moved, it moves. A finger going over
    // a box that was not chosen scrolls.
    const write = (at: Spot) => type(hit, toPage(page, at)), mouse = e.pointerType === 'mouse'
    if (!mouse && !chosen) return onTap(e, write)
    if (!chosen) doc().select([hit])
    moveObjects(e, page, mouse ? write : undefined)
    if (!mouse) onTap(e, write)
    return
  }
  const from = toPage(page, e)
  const box = (rect: Rect, more: Partial<TextBoxAnnotation>) => {
    const a = settled({ type: 'textbox', id: '', createdAt: 0, pageIndex: page, content: '', ...ui().styles.textbox, rect, ...more }, sizeOf(page))
    doc().pushHistory()
    type(doc().addAnnotation(a), undefined, true)
  }
  const { lineHeight, padX, padY } = styleOf(ui().styles.textbox)
  const put = (at: Point) => {
    const { textbox: style } = ui().styles
    // Hebrew grows to the left of the click, English to its right
    const right = style.align === 'right' || (style.align === 'start' && style.direction !== 'ltr')
    const w = padX * 2 + style.fontSize * 0.6
    box({ x: style.align === 'center' ? at.x - w / 2 : right ? at.x - w + padX : at.x - padX, y: at.y - padY - lineHeight / 2, width: w, height: 0 }, { autoWidth: true })
  }
  if (e.pointerType !== 'mouse') return onTap(e, at => put(toPage(page, at)))
  // Dragging out a box gives it that width
  let rect: Rect | null = null
  follow(e, {
    slop: 6,
    move: ev => { rect = rectOf(from, within(page, toPage(page, ev))); edit({ marquee: { page, rect } }) },
    end: moved => { edit({ marquee: null }); moved && rect && rect.width > 24 ? box(rect, { minHeight: rect.height > lineHeight * 1.8 ? rect.height : undefined }) : put(from) },
    cancel: () => edit({ marquee: null }),
  })
}

// ── Choosing and moving ─────────────────────────────────────────────────────

/** What a second press on an object does. */
export function openObject(id: string, at?: Point) {
  const a = find(id)
  if (a?.type === 'textbox') type(id, at)
  else if (a?.type === 'sticky') { doc().select([id]); edit({ note: id }) }
}

function objectDown(e: PointerEvent, page: number, id: string) {
  const { selectedIds, select } = doc()
  const was = selectedIds.includes(id), add = e.shiftKey || e.ctrlKey || e.metaKey
  const note = find(id)?.type === 'sticky'
  // A finger going over an object scrolls; it moves only what was chosen first
  if (e.pointerType === 'touch' && !was) return onTap(e, () => note ? openObject(id) : select([id]))
  if (!was) select(add ? [...selectedIds, id] : [id])
  const pressed = (at: Spot) => {
    if (add) { if (was) select(selectedIds.filter(x => x !== id)); return }
    if (note) return openObject(id)
    if (!was) return
    // Something else may lie under the frame of what is selected
    const under = document.elementsFromPoint(at.clientX, at.clientY).map(el => el.closest<HTMLElement>('[data-object]')?.dataset.object).find(Boolean)
    if (under && under !== id) return select([under])
    if (selectedIds.length > 1) return select([id])
    openObject(id, toPage(page, at))
  }
  if (e.pointerType === 'mouse') moveObjects(e, page, pressed)
  else { moveObjects(e, page); onTap(e, pressed) }
}

/** The text marked by its own lines stays where the text is. */
const canMove = (a: Annotation) => !('quads' in a && a.quads)

function moveObjects(e: PointerEvent, page: number, tapped?: (at: Spot) => void) {
  let picked: Annotation[] = [], onePage = false, now = page
  const from = toPage(page, e), before = doc().annotations
  follow(e, {
    scroll: true,
    slop: e.pointerType === 'mouse' ? 3 : 8,
    start: ev => {
      doc().pushHistory()
      // With Ctrl it is a copy that moves
      if (ev.ctrlKey || ev.metaKey) doc().paste(doc().annotations.filter(a => doc().selectedIds.includes(a.id)), page, 0, 0)
      picked = doc().annotations.filter(a => doc().selectedIds.includes(a.id) && canMove(a))
      onePage = picked.every(a => a.pageIndex === page)
    },
    move: ev => {
      if (!picked.length) return
      const over = onePage ? pageUnder(ev) : null
      if (over !== null) now = over
      const to = within(now, toPage(now, ev))
      let dx = to.x - from.x, dy = to.y - from.y
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
      const group = union(picked.map(bounds))
      if (!ev.altKey && onePage) {
        const others = doc().annotations.filter(a => a.pageIndex === now && !picked.some(p => p.id === a.id) && canMove(a) && isLoose(a)).map(bounds)
        const { rect, guides } = computeSnap({ ...group, x: group.x + dx, y: group.y + dy }, others, sizeOf(now), SNAP_TOLERANCE / pdf().zoom)
        if (!ev.shiftKey) { dx = rect.x - group.x; dy = rect.y - group.y }
        edit({ guides: { page: now, lines: ev.shiftKey ? [] : guides } })
      } else edit({ guides: null })
      doc().change(Object.fromEntries(picked.map(a => [a.id, { ...moved(a, dx, dy), ...(onePage ? { pageIndex: now } : {}) } as Partial<Annotation>])))
    },
    end: (moved, ev) => { if (!moved) { noted(); tapped?.(ev) } },
    cancel: () => back(before),
  })
}

/** As it was before the gesture, with nothing to undo. */
function back(before: Annotation[]) {
  if (doc().annotations === before) return
  useAnnotationsStore.setState({ annotations: before })
  doc().forgetHistory()
}

function handleDown(e: PointerEvent, page: number, handle: string) {
  const a = find(doc().selectedId)
  if (!a) return
  const before = doc().annotations, from = toPage(page, e)
  const r = frame(a), deg = turnOf(a), mid = centre(r)
  const go = (move: (p: Point, ev: PointerEvent) => void) => follow(e, {
    slop: 1, scroll: true,
    start: () => doc().pushHistory(),
    move: ev => move(toPage(page, ev), ev),
    cancel: () => back(before),
  })

  if (handle === 'rotate') {
    const angle = (p: Point) => Math.atan2(p.y - mid.y, p.x - mid.x) * 180 / Math.PI
    const first = angle(from)
    return go((p, ev) => {
      let to = deg + angle(p) - first
      to = ((to + 180) % 360 + 360) % 360 - 180
      const near = Math.round(to / 45) * 45
      to = ev.shiftKey ? Math.round(to / 15) * 15 : Math.abs(to - near) < 3 ? near : Math.round(to)
      if (to === -180) to = 180
      doc().change({ [a.id]: { rotation: to } as Partial<Annotation> })
      edit({ badge: { x: ev.clientX, y: ev.clientY, text: `${to}°` } })
    })
  }
  if (handle === 'a' || handle === 'b') {
    const [p0, p1] = ends(a as ShapeAnnotation)
    const moving = handle === 'a' ? p0 : p1, still = handle === 'a' ? p1 : p0
    return go((p, ev) => {
      const to = steady(still, { x: moving.x + p.x - from.x, y: moving.y + p.y - from.y }, ev.shiftKey)
      const points: [Point, Point] = handle === 'a' ? [to, still] : [still, to]
      doc().change({ [a.id]: { points, rect: around(points) } as Partial<Annotation> })
    })
  }

  const h = handle as Handle, corner = h.length === 2
  const own = a.type === 'image' || a.type === 'signature' || a.type === 'stamp'
  go((p, ev) => {
    const by = { x: p.x - from.x, y: p.y - from.y }
    const ratio = corner && (own ? !(ev.shiftKey && a.type === 'image') : ev.shiftKey && a.type !== 'textbox') && r.width ? r.height / r.width : 0
    if (a.type === 'textbox') {
      const min = a.fontSize + styleOf(a).padX * 2
      let to = stretch(r, deg, h, by, { min, middle: ev.altKey })
      const wide = h.includes('e') || h.includes('w')
      const next = { ...a, autoWidth: wide ? false : a.autoWidth, rect: to }
      const need = layout(next).height
      to = stretch(r, deg, h, by, { min, middle: ev.altKey, minHeight: need })
      if (!corner && wide) {
        // Only the width was taken hold of: the height follows the text, from the top down
        const height = Math.max(need, a.minHeight ?? 0)
        to = stretch({ ...to, height: r.height }, deg, 's', turn({ x: 0, y: height - r.height }, { x: 0, y: 0 }, deg))
      }
      doc().change({ [a.id]: { rect: to, autoWidth: next.autoWidth, ...(wide && !corner ? {} : { minHeight: to.height > need + 1 ? to.height : undefined }) } as Partial<Annotation> })
      return
    }
    let to = stretch(r, deg, h, by, { ratio, middle: ev.altKey, min: own ? 12 : 4 })
    if (!deg && !ratio && !ev.altKey) {
      const others = doc().annotations.filter(b => b.pageIndex === page && b.id !== a.id && canMove(b) && isLoose(b)).map(bounds)
      const s = snapEdges(to, h, others, page)
      to = s.rect
      edit({ guides: { page, lines: s.guides } })
    }
    doc().change({ [a.id]: fitted(a, to) })
  })
}

/** Only the sides that move look for something to line up with. */
function snapEdges(r: Rect, h: Handle, others: Rect[], page: number) {
  const x = h.includes('e') ? r.x + r.width : h.includes('w') ? r.x : null
  const y = h.includes('s') ? r.y + r.height : h.includes('n') ? r.y : null
  const { rect, guides } = computeSnap({ x: x ?? -1e6, y: y ?? -1e6, width: 0, height: 0 }, others, sizeOf(page), SNAP_TOLERANCE / pdf().zoom)
  const dx = x === null ? 0 : rect.x - x, dy = y === null ? 0 : rect.y - y
  return {
    guides: guides.filter(g => g.axis === 'x' ? x !== null : y !== null),
    rect: {
      x: h.includes('w') ? r.x + dx : r.x, y: h.includes('n') ? r.y + dy : r.y,
      width: r.width + (h.includes('w') ? -dx : dx), height: r.height + (h.includes('n') ? -dy : dy),
    },
  }
}

/** With Shift, a line keeps to steps of 45 degrees (15 for a fine one). */
function steady(from: Point, to: Point, on: boolean, step = 45): Point {
  if (!on) return to
  const len = Math.hypot(to.x - from.x, to.y - from.y), k = step * Math.PI / 180
  const a = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / k) * k
  return { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len }
}

function emptyDown(e: PointerEvent, page: number | null) {
  const { selectedIds, select } = doc(), add = e.shiftKey || e.ctrlKey || e.metaKey
  if (e.pointerType !== 'mouse') { if (selectedIds.length) onTap(e, () => select([])); return }
  if (page === null) { follow(e, { end: moved => { if (!moved) select([]) } }); return }
  // Around several objects with the mouse
  const from = toPage(page, e)
  follow(e, {
    slop: 5,
    move: ev => {
      const rect = rectOf(from, within(page, toPage(page, ev)))
      edit({ marquee: { page, rect } })
      const inIt = doc().annotations.filter(a => a.pageIndex === page && isLoose(a) && overlap(bounds(a), rect)).map(a => a.id)
      select(add ? [...new Set([...selectedIds, ...inIt])] : inIt)
    },
    end: moved => { edit({ marquee: null }); if (!moved && !add) select([]) },
    cancel: () => { edit({ marquee: null }); select(selectedIds) },
  })
}

// ── Drawing ─────────────────────────────────────────────────────────────────

const draft = <A extends Annotation>(page: number, a: Omit<A, 'id' | 'createdAt' | 'pageIndex'>) => ({ id: 'draft', createdAt: 0, pageIndex: page, ...a }) as unknown as A

/** Puts the finished drawing in the document. */
function keep(a: Annotation | null): string | null {
  edit({ draft: null })
  if (!a) return null
  const { id: _, createdAt: __, ...rest } = a
  doc().pushHistory()
  return doc().addAnnotation(rest)
}
/** A tool that makes one thing, and then lets it be moved about. */
function keepOne(a: Annotation) {
  const id = keep(a)!
  ui().setTool('select')
  doc().select([id])
  return id
}

function markDown(e: PointerEvent, page: number, kind: HighlightAnnotation['type']) {
  const from = toPage(page, e)
  const style = ui().styles[kind === 'highlight' ? 'mark' : kind]
  const { pdfDoc } = pdf()
  let onText: boolean | null = null
  const make = (to: Point, tap = false): Annotation | null => {
    if (known(pdfDoc, page)) onText ??= !!wordsBetween(page, from, from)
    if (onText) {
      const quads = wordsBetween(page, from, to) ?? []
      return quads.length ? draft<HighlightAnnotation>(page, { type: kind, rect: union(quads), quads, ...style }) : null
    }
    // No text here: a free stretch, as on a scan
    const rect = rectOf(from, within(page, to))
    return tap || Math.max(rect.width, rect.height) < 4 ? null : draft<HighlightAnnotation>(page, { type: kind, rect, ...style })
  }
  follow(e, {
    move: ev => edit({ draft: make(toPage(page, ev)) }),
    end: (moved, ev) => {
      noted()
      const to = moved ? toPage(page, ev) : from, done = () => keep(make(to, !moved))
      // Quicker than the page's text could be read
      if (known(pdfDoc, page)) done()
      else readText(pdfDoc, page).then(done)
    },
    cancel: () => edit({ draft: null }),
  })
}

function penDown(e: PointerEvent, page: number) {
  const points = [toPage(page, e)]
  const make = (list: Point[]) => draft<Extract<Annotation, { type: 'draw' }>>(page, { type: 'draw', points: list, ...ui().styles.draw })
  let straight = e.shiftKey, tip = points[0]
  follow(e, {
    slop: 1,
    each: ev => {
      straight ||= ev.shiftKey
      for (const c of ev.getCoalescedEvents?.() ?? [ev]) {
        tip = toPage(page, c)
        const last = points[points.length - 1]
        if (!straight && Math.hypot(tip.x - last.x, tip.y - last.y) > 0.4) points.push(tip)
      }
    },
    move: ev => edit({ draft: make(straight ? [points[0], steady(points[0], tip, ev.shiftKey, 15)] : [...points]) }),
    end: (moved, ev) => { noted(); keep(make(straight && moved ? [points[0], steady(points[0], toPage(page, ev), ev.shiftKey, 15)] : thin(points, 0.12 / pdf().zoom))) },
    cancel: () => edit({ draft: null }),
  })
}

function eraserDown(e: PointerEvent, page: number) {
  const before = doc().annotations
  let last = toPage(page, e), pushed = false
  const rub = (ev: Spot) => {
    const to = toPage(page, ev), { size, whole } = ui().styles.eraser, radius = size / 2 / pdf().zoom
    let hit = false
    const next = doc().annotations.flatMap((a): Annotation[] => {
      if (a.pageIndex !== page) return [a]
      if (a.type === 'draw') {
        const left = erased(a.points, last, to, radius + a.strokeWidth / 2)
        if (!left) return [a]
        hit = true
        return whole ? [] : left.map((points, i) => ({ ...a, points, id: i ? crypto.randomUUID?.() ?? `${a.id}-${i}-${Math.random()}` : a.id }))
      }
      if (a.type === 'highlight' || a.type === 'underline' || a.type === 'strikethrough') {
        const path = rectOf(last, to), wide = { x: path.x - radius, y: path.y - radius, width: path.width + radius * 2, height: path.height + radius * 2 }
        if (!(a.quads ?? [a.rect]).some(q => overlap(q, wide))) return [a]
        hit = true
        return []
      }
      return [a]
    })
    last = to
    if (!hit) return
    if (!pushed) { pushed = true; doc().pushHistory() }
    useAnnotationsStore.setState({ annotations: next })
    pdf().setHasUnsavedChanges(true)
  }
  const show = (ev: Spot) => edit({ over: { page, at: toPage(page, ev) } })
  rub(e)
  show(e)
  follow(e, {
    slop: 0,
    each: ev => { for (const c of ev.getCoalescedEvents?.() ?? [ev]) rub(c) },
    move: show,
    end: () => { noted(); if (e.pointerType !== 'mouse') edit({ over: null }) },
    cancel: () => { edit({ over: null }); if (pushed) back(before) },
  })
}

function shapeDown(e: PointerEvent, page: number, redact: boolean) {
  const from = toPage(page, e), style = ui().styles.shape
  const line = !redact && (style.shape === 'line' || style.shape === 'arrow')
  const make = (to: Point, even: boolean): ShapeAnnotation => {
    if (redact) return draft(page, { type: 'shape', shape: 'rect', rect: rectOf(from, within(page, to)), strokeColor: 'transparent', fillColor: ui().styles.redact.fillColor, strokeWidth: 0, opacity: 1, redact: true })
    if (line) { const points: [Point, Point] = [from, steady(from, to, even)]; return draft(page, { type: 'shape', ...style, rect: around(points), points }) }
    if (even) { const d = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)); to = { x: from.x + d * Math.sign(to.x - from.x), y: from.y + d * Math.sign(to.y - from.y) } }
    return draft(page, { type: 'shape', ...style, rect: rectOf(from, to) })
  }
  follow(e, {
    move: ev => edit({ draft: make(toPage(page, ev), ev.shiftKey) }),
    end: (moved, ev) => {
      noted()
      if (redact) { const a = make(toPage(page, ev), false); keep(moved && a.rect.width > 2 && a.rect.height > 2 ? a : null); return }
      // Just pressed: a shape of an ordinary size
      const to = moved ? toPage(page, ev) : { x: from.x + 120, y: from.y + (line ? 0 : 80) }
      keepOne(make(to, ev.shiftKey))
    },
    cancel: () => edit({ draft: null }),
  })
}

/** Lying entirely on the page, around `at`. */
export function placed(page: number, at: Point, width: number, height: number): Rect {
  const s = sizeOf(page)
  return { x: Math.max(0, Math.min(s.width - width, at.x - width / 2)), y: Math.max(0, Math.min(s.height - height, at.y - height / 2)), width, height }
}

/** What the stamp tool puts down at a point. */
export function newStamp(page: number, at: Point): Annotation {
  const { text, color, isHebrew } = ui().styles.stamp, fontSize = 22, { width, height } = stampSize(text, fontSize)
  return draft<StampAnnotation>(page, { type: 'stamp', rect: placed(page, at, width, height), text, color, isHebrew, fontSize, rotation: -8 })
}
export function newSignature(page: number, at: Point): Annotation | null {
  const s = useEdit.getState().placing
  return s && draft<SignatureAnnotation>(page, { type: 'signature', rect: placed(page, at, s.width, s.height), imageData: s.imageData, rotation: 0 })
}

/** A finger moves the page, where the browser was told to leave it to us. */
function scrollDown(e: PointerEvent) {
  const box = scroller()
  let x = e.clientX, y = e.clientY, at = e.timeStamp, vx = 0, vy = 0
  follow(e, {
    slop: 8,
    start: ev => { x = ev.clientX; y = ev.clientY },
    move: ev => {
      const dx = x - ev.clientX, dy = y - ev.clientY, dt = Math.max(1, ev.timeStamp - at)
      if (!dx && !dy) return
      box.scrollBy(dx, dy)
      vx = vx * 0.3 + dx / dt * 0.7; vy = vy * 0.3 + dy / dt * 0.7
      x = ev.clientX; y = ev.clientY; at = ev.timeStamp
    },
    // Let go on the way, it runs on and comes to rest
    end: (moved, ev) => {
      if (!moved || ev.timeStamp - at > 80) return
      let was = performance.now(), stopped = false
      const stop = () => { stopped = true }
      window.addEventListener('pointerdown', stop, { capture: true, once: true })
      const run = (now: number) => {
        const dt = Math.max(0, now - was), less = 0.996 ** dt
        was = now
        box.scrollBy(vx * dt, vy * dt)
        vx *= less; vy *= less
        if (!stopped && Math.hypot(vx, vy) > 0.03) requestAnimationFrame(run); else window.removeEventListener('pointerdown', stop, true)
      }
      requestAnimationFrame(run)
    },
  })
}

// ── In ──────────────────────────────────────────────────────────────────────

/** One finger draws with these, and the page stays where it is */
const DRAWS = new Set(['highlight', 'underline', 'strikethrough', 'draw', 'eraser', 'shapes', 'redact'])

export function pointerDown(e: PointerEvent) {
  // A pen can be turned around, to its other end
  const rubs = e.pointerType === 'pen' && e.button === 5
  if (e.button !== 0 && !rubs || !e.isPrimary || isHand(e)) return
  const t = e.target as Element
  if (t.closest('[data-ui], button, input, select, textarea, a')) return
  if (useEdit.getState().menu) edit({ menu: null })
  const tool = ui().activeTool
  const typing = useEdit.getState().typing
  const page = +(t.closest('[id^="page-"]')?.id.slice(5) ?? NaN)
  const onPage = Number.isInteger(page)
  const handle = t.closest<HTMLElement>('[data-handle]')?.dataset.handle

  const grip = t.closest<HTMLElement>('[data-grip]')?.dataset.grip as 'from' | 'to' | undefined

  if (grip) { e.preventDefault(); return gripDown(e, grip) }
  if (onPage && handle) { e.preventDefault(); return handleDown(e, page, handle) }
  if (onPage && t.closest('[data-rim]')) { e.preventDefault(); return moveObjects(e, page) }
  const ended = stopTyping()
  if (useEdit.getState().note) edit({ note: null })

  const id = t.closest<HTMLElement>('[data-object]')?.dataset.object ?? t.closest<HTMLElement>('[data-body]')?.dataset.body ?? null
  const mouse = e.pointerType === 'mouse', words = tool === 'select' && onPage && !id ? overText(e, page, mouse ? 0.15 : 0.5) : -1
  if (words >= 0 && mouse) { doc().select([]); return selectDown(e, page, words) }
  if (mouse) unselect()
  else if (marked()) onTap(e, unselect)
  if (words >= 0) restDown(e, page, words)
  if (tool === 'select' || tool === 'image' || tool === 'toolbox') return onPage && id ? objectDown(e, page, id) : emptyDown(e, onPage ? page : null)
  if (!onPage) { doc().select([]); return }
  if (DRAWS.has(tool)) {
    if (e.pointerType === 'touch' && fingerMoves()) return scrollDown(e)
    if (rubs) return eraserDown(e, page)
  }
  switch (tool) {
    case 'text':
      // Going out of one box is not yet the start of another
      if (ended && !(id && id !== typing)) { doc().select([]); noted(); return }
      if (!id) doc().select([])
      return textDown(e, page, id && find(id)?.type === 'textbox' ? id : null, !!id && doc().selectedIds.includes(id))
    case 'edit-text':
      doc().select([])
      return id && find(id)?.type === 'textbox' ? onTap(e, at => type(id, toPage(page, at))) : existingDown(e, page)
    case 'highlight': case 'underline': case 'strikethrough': return markDown(e, page, tool)
    case 'draw': return penDown(e, page)
    case 'eraser': return eraserDown(e, page)
    case 'shapes': return shapeDown(e, page, false)
    case 'redact': return shapeDown(e, page, true)
    case 'stamp': return onTap(e, at => { keepOne(newStamp(page, toPage(page, at))) })
    case 'signature': return onTap(e, at => { const s = newSignature(page, toPage(page, at)); if (s) { edit({ placing: null }); keepOne(s) } })
    case 'comment': return onTap(e, at => {
      const p = toPage(page, at)
      const id = keepOne(draft<StickyAnnotation>(page, { type: 'sticky', position: placed(page, p, PIN, PIN), content: '', color: '#fde047', author: ui().authorName, isOpen: false }))
      edit({ note: id, fresh: id })
    })
  }
}

/** The mouse over a page, for what follows it. */
export function pointerOver(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  const tool = ui().activeTool
  if (tool === 'select' && !e.buttons) {
    const el = (e.target as Element).closest<HTMLElement>('.pdf-page-wrapper')
    el?.toggleAttribute('data-words', overText(e, +el.id.slice(5)) >= 0)
  }
  const shows = tool === 'edit-text' || tool === 'eraser' || tool === 'stamp' || (tool === 'signature' && useEdit.getState().placing)
  const page = shows ? pageUnder(e) : null
  if (page === null) { if (useEdit.getState().over) edit({ over: null }); return }
  edit({ over: { page, at: toPage(page, e) } })
}

/** The right button, or a finger that rests: what can be done here. */
export function menuAt(e: MouseEvent) {
  const t = e.target as Element
  if (t.closest('textarea, input, select, [data-ui]')) return
  const page = +(t.closest('[id^="page-"]')?.id.slice(5) ?? NaN)
  if (!Number.isInteger(page) || ui().activeTool !== 'select') { e.preventDefault(); return }
  e.preventDefault()
  // A finger resting on the text marks it
  if ((e as PointerEvent).pointerType !== 'mouse' && overText(e, page, 0.5) >= 0 && !t.closest('[data-object], [data-body]')) return
  stopCurrent?.()
  const id = t.closest<HTMLElement>('[data-object]')?.dataset.object ?? t.closest<HTMLElement>('[data-body]')?.dataset.body
  if (id && !doc().selectedIds.includes(id)) doc().select([id])
  if (!id) doc().select([])
  noted()
  edit({ menu: { x: e.clientX, y: e.clientY, page, at: toPage(page, e), ids: id ? doc().selectedIds : [] } })
}


/** What is being written in stays above the keyboard, which takes its time to come up, and out from under the bars. */
export function keepInView(el: HTMLElement) {
  const show = () => {
    const box = scroller(), v = window.visualViewport, r = el.getBoundingClientRect(), bars = document.documentElement.classList.contains('phone') ? 84 : 12
    const view = box.getBoundingClientRect(), top = view.top + bars, bottom = Math.min(view.bottom, v ? v.offsetTop + v.height : Infinity) - bars
    if (r.bottom > bottom) box.scrollTop += Math.min(r.bottom - bottom, r.top - top)
    else if (r.top < top) box.scrollTop -= Math.min(top - r.top, bottom - r.bottom)
  }
  const wait = setTimeout(show, 80)
  const done = () => { clearTimeout(wait); window.visualViewport?.removeEventListener('resize', show) }
  window.visualViewport?.addEventListener('resize', show)
  el.addEventListener('blur', done, { once: true })
  return done
}
