import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../store'
import { menuAt, pointerDown, pointerOver } from '../../edit/gestures'
import { penIsNear } from '../../edit/pen'
import { useEdit } from '../../edit/state'
import { takePlace, useTabs } from '../../store/tabs'
import { pageTurning, slideIn, spreads, useDisplay } from '../../read/view'
import { watchSelection } from '../../read/selection'
import { PDFPage } from './PDFPage'
import { useDocuments } from '../../hooks/useDocuments'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useLibrary, rememberPage } from '../../store/library'
import { DocRow } from '../../shell/Docs'
import { isNative } from '../../native/host'
import { pickFor } from '../../native/original'
import { Icon } from '../../ui/Icon'
import { Art } from '../../ui/Art'
import { calm } from '../../ui/motion'
import { SPREAD_GAP } from '../../utils/fitZoom'

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 5
const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z))

/** A spot on the paper, to be put back under the same finger after the zoom. */
interface Anchor { page: HTMLElement; fx: number; fy: number; x: number; y: number }
function anchorAt(el: HTMLElement, x: number, y: number, toX = x, toY = y): Anchor | null {
  let best: HTMLElement | null = null, near = Infinity
  for (const page of el.querySelectorAll<HTMLElement>('[id^="page-"]')) {
    const r = page.getBoundingClientRect()
    const d = Math.max(r.top - y, y - r.bottom, 0) + Math.max(r.left - x, x - r.right, 0)
    if (d < near) { near = d; best = page }
    if (!d) break
  }
  if (!best) return null
  const r = best.getBoundingClientRect()
  return { page: best, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height, x: toX, y: toY }
}

export const PDFViewer: React.FC<{ emptyState?: React.ReactNode; footer?: React.ReactNode }> = ({ emptyState, footer }) => {
  const { pdfDoc, pageCount, currentPage, setCurrentPage, zoom, setZoom, viewMode, pageOrder, isLoading, loadingProgress } =
    usePick(usePDFStore, 'pdfDoc', 'pageCount', 'currentPage', 'setCurrentPage', 'zoom', 'setZoom', 'viewMode', 'pageOrder', 'isLoading', 'loadingProgress')
  const showDropOverlay = useUIStore(s => s.showDropOverlay)
  const phone = useIsMobile()
  // The options have room of their own beside the pages, whether or not there are any just now:
  // pages that step aside whenever something is selected would never hold still
  const panel = useUIStore(s => s.rightPanelOpen && s.editing)
  // Another document is other pages, though they have the same numbers
  const tab = useTabs(s => s.active)
  const cover = useDisplay(s => s.cover), paper = useDisplay(s => s.paper)
  const containerRef = useRef<HTMLDivElement>(null)
  const pagesRef = useRef<HTMLDivElement>(null)
  const [visiblePages, setVisiblePages] = useState<Set<number>>(new Set([0]))

  // On mobile, fit zoom to screen width from the document's TRUE natural page
  // width (pdf.js viewport at scale 1 — not the placeholder in pageInfos).
  const fitToWidth = async () => {
    if (!pdfDoc || window.innerWidth >= 768) return
    try {
      const { pageOrder, pageInfos, viewMode } = usePDFStore.getState()
      const first = pageOrder[0] ?? 0
      const page = await pdfDoc.getPage(first + 1)
      const rotation = (((page.rotate || 0) + (pageInfos[first]?.rotation || 0)) % 360 + 360) % 360
      const naturalW = page.getViewport({ scale: 1, rotation }).width
      const cw = containerRef.current?.clientWidth || window.innerWidth
      // A spread is two pages plus the gap between them
      const perSpread = viewMode === 'two-page' ? 2 : 1
      const available = cw - 16 - (perSpread - 1) * SPREAD_GAP
      const fit = Math.max(MIN_ZOOM, Math.min(available / (naturalW * perSpread), 1.5))
      fitZoomRef.current = fit
      setZoom(fit)
    } catch { /* keep current zoom */ }
  }

  // Refit on load and whenever the spread changes — switching to two-page
  // otherwise left the second page hanging off the side of the screen
  useEffect(() => { fitToWidth() }, [viewMode]) // eslint-disable-line react-hooks/exhaustive-deps

  // A document opens at the page where reading stopped. Until it is there, what
  // happens to be on screen is not the reader's choice and must not be recorded.
  const settled = useRef(false)
  useLayoutEffect(() => {
    settled.current = false
    if (!pdfDoc) return
    let live = true
    fitToWidth().then(() => requestAnimationFrame(() => {
      if (!live) return
      const page = usePDFStore.getState().currentPage, place = takePlace(), el = document.getElementById(`page-${page}`), box = containerRef.current!
      if (page > 0) el?.scrollIntoView({ block: 'start' })
      // One that was open already is where it was left, to the line
      if (el && place?.page === page) {
        const r = el.getBoundingClientRect(), view = box.getBoundingClientRect()
        box.scrollTop += r.top - view.top + place.y * r.height
        if (!phone) box.scrollLeft += r.left - view.left + place.x * r.width
      }
      settled.current = true
    }))
    return () => { live = false }
  }, [pdfDoc]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (pdfDoc && settled.current) rememberPage(usePDFStore.getState().fileName, currentPage) }, [currentPage, pdfDoc])

  // Re-fit when the device rotates (large width change, not keyboard show/hide)
  useEffect(() => {
    let lastW = window.innerWidth
    const onResize = () => {
      const w = window.innerWidth
      if (Math.abs(w - lastW) > 150) { lastW = w; fitToWidth() }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [pdfDoc]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Anchored zoom: keep the point under the fingers/cursor stationary ────
  const pendingAnchor = useRef<Anchor | null>(null)

  /** Zoom so that what is at (x, y) now ends up at (toX, toY). */
  const applyZoom = useCallback((newZoom: number, x?: number, y?: number, toX?: number, toY?: number) => {
    const el = containerRef.current
    const next = clampZoom(newZoom)
    if (!el || next === usePDFStore.getState().zoom) return
    const r = el.getBoundingClientRect()
    pendingAnchor.current = anchorAt(el, x ?? r.left + r.width / 2, y ?? r.top + r.height / 2, toX, toY)
    setZoom(next)
  }, [setZoom])

  useLayoutEffect(() => {
    const a = pendingAnchor.current, el = containerRef.current
    if (!a || !el) return
    pendingAnchor.current = null
    const r = a.page.getBoundingClientRect()
    el.scrollTop += r.top + a.fy * r.height - a.y
    el.scrollLeft += r.left + a.fx * r.width - a.x
  }, [zoom])

  // ── Pinch and double-tap ──────────────────────────────────────────────────
  // The pages follow the two fingers exactly, as a picture; what is left at the
  // end is drawn anew. Double-tap goes between the page's width and 2× there.
  const fitZoomRef = useRef(1)
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el || !pdfDoc) return
    let pinch: { dist: number; x: number; y: number; zoom: number; to: number; nowX: number; nowY: number } | null = null
    let frame = 0

    const read = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]]
      return { dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }
    }
    const onTouchStart = (e: TouchEvent) => {
      // A pen and the hand that holds it are no two fingers
      if (e.touches.length !== 2 || penIsNear()) return
      e.preventDefault()
      const at = read(e), zoom = usePDFStore.getState().zoom
      pinch = { ...at, zoom, to: zoom, nowX: at.x, nowY: at.y }
      const r = pagesRef.current!.getBoundingClientRect()
      pagesRef.current!.style.transformOrigin = `${at.x - r.left}px ${at.y - r.top}px`
    }
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return
      e.preventDefault()
      const at = read(e)
      Object.assign(pinch, { to: clampZoom(pinch.zoom * at.dist / pinch.dist), nowX: at.x, nowY: at.y })
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (pinch) pagesRef.current!.style.transform = `translate(${pinch.nowX - pinch.x}px, ${pinch.nowY - pinch.y}px) scale(${pinch.to / pinch.zoom})`
      })
    }
    const onTouchEnd = (e: TouchEvent) => {
      if (pinch) {
        if (e.touches.length >= 2) return
        const p = pinch
        pinch = null
        cancelAnimationFrame(frame)
        pagesRef.current!.style.transform = ''
        lastTapRef.current = null
        // Close to the width of the screen means the width of the screen
        const to = Math.abs(p.to / fitZoomRef.current - 1) < 0.06 ? fitZoomRef.current : p.to
        if (to !== p.zoom) applyZoom(to, p.x, p.y, p.nowX, p.nowY)
        else { el.scrollTop -= p.nowY - p.y; el.scrollLeft -= p.nowX - p.x }
        return
      }
      // Double-tap to zoom (select mode only — tools use taps for editing)
      if (useUIStore.getState().activeTool !== 'select' || (e.target as Element).closest?.('[data-object], [data-body], [data-ui], input, textarea, button')) return
      if (e.changedTouches.length !== 1 || e.touches.length !== 0) return
      const t = e.changedTouches[0]
      const now = Date.now()
      const last = lastTapRef.current
      if (last && now - last.t < 300 && Math.hypot(t.clientX - last.x, t.clientY - last.y) < 30) {
        lastTapRef.current = null
        const z = usePDFStore.getState().zoom, fit = fitZoomRef.current
        applyZoom(Math.abs(z - fit) < 0.05 ? fit * 2 : fit, t.clientX, t.clientY)
      } else {
        lastTapRef.current = { t: now, x: t.clientX, y: t.clientY }
      }
    }

    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchEnd)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [pdfDoc, applyZoom])

  // ── Everything the pointer does on the pages ──────────────────────────────
  const tool = useUIStore(s => s.activeTool)
  useEffect(() => {
    const el = containerRef.current!
    const away = () => { if (useEdit.getState().over) useEdit.setState({ over: null }) }
    el.addEventListener('pointerdown', pointerDown)
    el.addEventListener('pointermove', pointerOver)
    el.addEventListener('pointerleave', away)
    el.addEventListener('contextmenu', menuAt)
    const unwatch = watchSelection(), unturn = pageTurning(el)
    return () => {
      unwatch()
      unturn()
      el.removeEventListener('pointerdown', pointerDown)
      el.removeEventListener('pointermove', pointerOver)
      el.removeEventListener('pointerleave', away)
      el.removeEventListener('contextmenu', menuAt)
    }
  }, [])

  // ── Lazy rendering + current-page sync from scroll ────────────────────────
  const scrollSetPage = useRef<number | null>(null)
  const ratiosRef = useRef<Map<number, number>>(new Map())
  // Pages currently intersecting the viewport. The rendered set is derived
  // from this each time, so it SHRINKS as well as grows — an ever-growing set
  // kept every visited page's full-resolution canvas alive (~12MB per A4 page
  // at mobile DPR), which crashed the tab on long documents.
  const intersectingRef = useRef<Set<number>>(new Set())

  useEffect(() => {
    if (!containerRef.current || !pdfDoc) return
    const container = containerRef.current
    intersectingRef.current.clear()
    ratiosRef.current.clear()

    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        const match = entry.target.id.match(/^page-(\d+)$/)
        if (!match) return
        const idx = parseInt(match[1])
        ratiosRef.current.set(idx, entry.isIntersecting ? entry.intersectionRatio : 0)
        if (entry.isIntersecting) intersectingRef.current.add(idx)
        else intersectingRef.current.delete(idx)
      })

      // Render what's on screen plus one page of buffer on each side, in the
      // order the pages are shown
      const next = new Set<number>()
      const order = usePDFStore.getState().pageOrder
      intersectingRef.current.forEach(idx => {
        const at = order.indexOf(idx)
        for (const i of [at, at - 1, at + 1]) if (order[i] !== undefined) next.add(order[i])
      })
      // Never end up with nothing rendered (e.g. mid-layout with no entries yet)
      if (next.size === 0) next.add(usePDFStore.getState().currentPage)

      setVisiblePages(prev => {
        if (prev.size === next.size && [...next].every(i => prev.has(i))) return prev
        return next
      })

      // The most-visible page becomes the current page (keeps the header
      // indicator and pages sheet in sync while scrolling)
      let best = -1, bestRatio = 0
      ratiosRef.current.forEach((ratio, idx) => {
        if (ratio > bestRatio) { bestRatio = ratio; best = idx }
      })
      if (settled.current && best >= 0 && bestRatio > 0 && best !== usePDFStore.getState().currentPage) {
        scrollSetPage.current = best
        setCurrentPage(best)
      }
    }, { root: container, threshold: [0.01, 0.25, 0.5, 0.75, 1] })

    container.querySelectorAll('[id^="page-"]').forEach(el => observer.observe(el))
    return () => observer.disconnect()
  }, [pdfDoc, pageCount, viewMode, cover, pageOrder, setCurrentPage])

  const shownPage = useRef(currentPage)
  // Scroll to current page on explicit navigation (not scroll-derived sync)
  useEffect(() => {
    if (scrollSetPage.current === currentPage) { scrollSetPage.current = null; return }
    if (!settled.current) return
    if (usePDFStore.getState().viewMode === 'single') {
      containerRef.current!.scrollTop = 0
      const { pageOrder } = usePDFStore.getState(), was = shownPage.current
      shownPage.current = currentPage
      return slideIn(document.getElementById(`page-${currentPage}`), pageOrder.indexOf(currentPage) >= pageOrder.indexOf(was))
    }
    const el = document.getElementById(`page-${currentPage}`)
    el?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' })
  }, [currentPage])

  // Ctrl+wheel, and pinching a touchpad, which arrives as the same thing in
  // finer steps. Anchored at the cursor.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const by = Math.max(-100, Math.min(100, e.deltaY))
      applyZoom(usePDFStore.getState().zoom * Math.exp(-by * 0.0012 * (Math.abs(by) < 30 ? 6 : 1)), e.clientX, e.clientY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [applyZoom])

  const pages = useMemo(() => {
    if (!pdfDoc) return null
    return spreads(pageOrder, viewMode, cover).map((group, gi) => (
      <div key={`${tab}-${gi}`} className="pdf-page-group" style={{ display: viewMode === 'single' && group[0] !== currentPage ? 'none' : 'flex', justifyContent: 'center', gap: SPREAD_GAP }}>
        {group.map(pageIdx => (
          <PDFPage key={pageIdx} pageIndex={pageIdx} isVisible={visiblePages.has(pageIdx)} isCurrent={pageIdx === currentPage} />
        ))}
      </div>
    ))
  }, [tab, pdfDoc, viewMode, cover, pageOrder, visiblePages, currentPage])

  // Sideways only when the page really is wider than the screen: otherwise a
  // finger going down drags everything along with it
  const [sideways, setSideways] = useState(false)
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el || !phone) return setSideways(false)
    const check = () => setSideways(!!pdfDoc && pagesRef.current!.scrollWidth > el.clientWidth + 1)
    check()
    const watch = new ResizeObserver(check)
    watch.observe(el)
    watch.observe(pagesRef.current!)
    return () => watch.disconnect()
  }, [phone, pdfDoc, zoom, viewMode])

  return (
    <div
      ref={containerRef}
      className="flex-1 relative pdf-scroll-container"
      data-tool={tool}
      data-panel={panel || undefined}
      data-paper={paper}
      data-view={viewMode}
      style={{
        background: 'var(--canvas)',
        overflow: phone && !sideways ? 'hidden auto' : 'auto',
        // Browser handles panning; two-finger pinch reaches our JS handler
        touchAction: phone && !sideways ? 'pan-y' : 'pan-x pan-y',
      }}
    >
      {showDropOverlay && (
        <div className="drop-overlay">
          <div className="drop over" style={{ width: 'auto', padding: '30px 60px' }}><Art name="open" play /><b>שחרר כאן</b></div>
        </div>
      )}

      {isLoading && (
        <div className="loading" role="status">
          <b>{pdfDoc ? 'טוען…' : 'פותח את המסמך…'}</b>
          <div><i style={{ transform: `scaleX(${loadingProgress / 100})` }} /></div>
        </div>
      )}

      {/* Empty state */}
      {!pdfDoc && !isLoading && (
        <div className="start">
          {emptyState ?? <EmptyState />}
        </div>
      )}

      {/* Pages. With none there is no room for them either: it was an empty screen under the form of a new document */}
      <div
        ref={pagesRef}
        className="pdf-pages-container"
        style={{
          display: pdfDoc ? 'flex' : 'none',
          flexDirection: 'column',
          alignItems: 'center',
          minHeight: '100%'
        }}
      >
        {pages}
        {pdfDoc && footer}
      </div>
    </div>
  )
}

const EmptyState: React.FC = () => {
  const { openFile, openUrl, openSaved } = useDocuments()
  const documents = useLibrary(s => s.documents)
  const [url, setUrl] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const load = () => { if (url.trim()) openUrl(url.trim()) }

  return (
    <div className="stack" style={{ width: 'min(440px, 100%)', padding: 16 }}>
      <button type="button" className="drop" onClick={() => pickFor(input.current!)}>
        <Art name="open" /><b>פתיחת PDF</b><span className="m">בוחרים קובץ, או גוררים אותו לכאן</span>
      </button>
      <input ref={input} type="file" accept=".pdf,application/pdf" hidden
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) openFile(f, null) }} />
      {!isNative && (
        <div className="row">
          <input className="t grow" placeholder="או כתובת של PDF באינטרנט" aria-label="כתובת של PDF" dir="ltr" value={url}
            onChange={e => setUrl(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') load() }} />
          <button type="button" className="pill" style={{ minHeight: 52 }} onClick={load}>טעינה</button>
        </div>
      )}
      {documents.length > 0 && <>
        <b style={{ marginTop: 14 }}>אחרונים</b>
        {documents.slice(0, 4).map(d => <DocRow key={d.id} d={d} onOpen={() => openSaved(d, null)} />)}
      </>}
    </div>
  )
}
