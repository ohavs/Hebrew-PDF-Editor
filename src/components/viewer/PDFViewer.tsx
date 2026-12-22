import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react'
import { usePDFStore, useUIStore, useAnnotationsStore } from '../../store'
import { PDFPage } from './PDFPage'
import { useDocuments } from '../../hooks/useDocuments'
import { useLibrary, rememberPage } from '../../store/library'
import { DocRow } from '../../shell/Docs'
import { isNative } from '../../native/host'
import { Icon } from '../../ui/Icon'
import { Art } from '../../ui/Art'
import { calm } from '../../ui/motion'
import { SPREAD_GAP } from '../../utils/fitZoom'

export const PDFViewer: React.FC<{ emptyState?: React.ReactNode; footer?: React.ReactNode }> = ({ emptyState, footer }) => {
  const { pdfDoc, pageCount, currentPage, setCurrentPage, zoom, setZoom, viewMode, pageOrder, isLoading, loadingProgress } = usePDFStore()
  const showDropOverlay = useUIStore(s => s.showDropOverlay)
  const containerRef = useRef<HTMLDivElement>(null)
  const [visiblePages, setVisiblePages] = useState<Set<number>>(new Set([0]))

  // On mobile, fit zoom to screen width from the document's TRUE natural page
  // width (pdf.js viewport at scale 1 — not the placeholder in pageInfos).
  const fitToWidth = async () => {
    if (!pdfDoc || window.innerWidth >= 768) return
    try {
      const firstDisplayed = (usePDFStore.getState().pageOrder[0] ?? 0) + 1
      const page = await pdfDoc.getPage(firstDisplayed)
      const rotation = ((page.rotate || 0) % 360 + 360) % 360
      const naturalW = page.getViewport({ scale: 1, rotation }).width
      const cw = containerRef.current?.clientWidth || window.innerWidth
      // A spread is two pages plus the gap between them
      const perSpread = usePDFStore.getState().viewMode === 'two-page' ? 2 : 1
      const available = cw - 16 - (perSpread - 1) * SPREAD_GAP
      const fit = Math.max(0.25, Math.min(available / (naturalW * perSpread), 1.5))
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
      const page = usePDFStore.getState().currentPage
      if (page > 0) document.getElementById(`page-${page}`)?.scrollIntoView({ block: 'start' })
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
  const pendingAnchor = useRef<{ ax: number; ay: number; ratio: number; scrollTop: number; scrollLeft: number } | null>(null)

  const applyZoom = useCallback((newZoom: number, anchorClientX?: number, anchorClientY?: number) => {
    const el = containerRef.current
    const old = usePDFStore.getState().zoom
    const clamped = Math.max(0.25, Math.min(3, Math.round(newZoom * 100) / 100))
    if (!el || clamped === old) return
    const rect = el.getBoundingClientRect()
    const ax = (anchorClientX ?? rect.left + rect.width / 2) - rect.left
    const ay = (anchorClientY ?? rect.top + rect.height / 2) - rect.top
    pendingAnchor.current = { ax, ay, ratio: clamped / old, scrollTop: el.scrollTop, scrollLeft: el.scrollLeft }
    setZoom(clamped)
  }, [setZoom])

  useLayoutEffect(() => {
    const p = pendingAnchor.current
    const el = containerRef.current
    if (!p || !el) return
    pendingAnchor.current = null
    el.scrollTop = (p.scrollTop + p.ay) * p.ratio - p.ay
    el.scrollLeft = (p.scrollLeft + p.ax) * p.ratio - p.ax
  }, [zoom])

  // ── Stepped pinch-to-zoom + double-tap ────────────────────────────────────
  // Pinch snaps to 10% increments (same steps as the +/- buttons) so the
  // gesture feels controlled instead of jittery. Double-tap toggles between
  // fit-width and 2× around the tap point (select mode only).
  const fitZoomRef = useRef(1)
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el || !pdfDoc) return

    let pinch: { startDist: number; startZoom: number; lastStepped: number } | null = null

    const midpoint = (e: TouchEvent) => ({
      x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
      y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
    })

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault()
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        )
        const z = usePDFStore.getState().zoom
        pinch = { startDist: dist, startZoom: z, lastStepped: z }
      }
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return
      e.preventDefault()
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      )
      const raw = pinch.startZoom * (dist / pinch.startDist)
      // Snap to 10% steps — controlled, never "goes crazy"
      const stepped = Math.max(0.25, Math.min(3, Math.round(raw * 10) / 10))
      if (stepped !== pinch.lastStepped) {
        pinch.lastStepped = stepped
        const m = midpoint(e)
        applyZoom(stepped, m.x, m.y)
      }
    }

    const onTouchEnd = (e: TouchEvent) => {
      if (pinch) { if (e.touches.length < 2) pinch = null; return }
      // Double-tap to zoom (select mode only — tools use taps for editing)
      if (useUIStore.getState().activeTool !== 'select') return
      if (e.changedTouches.length !== 1 || e.touches.length !== 0) return
      const t = e.changedTouches[0]
      const now = Date.now()
      const last = lastTapRef.current
      if (last && now - last.t < 300 && Math.hypot(t.clientX - last.x, t.clientY - last.y) < 30) {
        lastTapRef.current = null
        const z = usePDFStore.getState().zoom
        const target = Math.abs(z - fitZoomRef.current) < 0.05 ? Math.min(3, fitZoomRef.current * 2) : fitZoomRef.current
        applyZoom(target, t.clientX, t.clientY)
      } else {
        lastTapRef.current = { t: now, x: t.clientX, y: t.clientY }
      }
    }

    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
    }
  }, [pdfDoc, applyZoom])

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

      // Render what's on screen plus one page of buffer on each side
      const next = new Set<number>()
      intersectingRef.current.forEach(idx => {
        next.add(idx)
        if (idx > 0) next.add(idx - 1)
        if (idx < pageCount - 1) next.add(idx + 1)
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

    const timer = setTimeout(() => {
      document.querySelectorAll('[id^="page-"]').forEach(el => observer.observe(el))
    }, 100)

    return () => { observer.disconnect(); clearTimeout(timer) }
  }, [pdfDoc, pageCount, viewMode, pageOrder])

  // Scroll to current page on explicit navigation (not scroll-derived sync)
  useEffect(() => {
    if (scrollSetPage.current === currentPage) { scrollSetPage.current = null; return }
    if (!settled.current) return
    const el = document.getElementById(`page-${currentPage}`)
    el?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' })
  }, [currentPage])

  // Ctrl+wheel zoom, anchored at cursor
  const handleWheel = useCallback((e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      const delta = e.deltaY < 0 ? 0.1 : -0.1
      const z = usePDFStore.getState().zoom
      applyZoom(Math.round((z + delta) * 10) / 10, e.clientX, e.clientY)
    }
  }, [applyZoom])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [handleWheel])

  const renderPages = () => {
    if (!pdfDoc) return null
    const pages = viewMode === 'two-page'
      ? pageOrder.reduce<number[][]>((acc, idx, i) => {
          if (i % 2 === 0) acc.push([idx])
          else acc[acc.length - 1].push(idx)
          return acc
        }, [])
      : pageOrder.map(idx => [idx])

    return pages.map((group, gi) => (
      <div
        key={gi}
        className="pdf-page-group"
        style={{
          display: 'flex',
          justifyContent: 'center',
          gap: 16,
        }}
      >
        {group.map(pageIdx => (
          <PDFPage
            key={pageIdx}
            pageIndex={pageIdx}
            isVisible={visiblePages.has(pageIdx)}
            isCurrent={pageIdx === currentPage}
          />
        ))}
      </div>
    ))
  }

  return (
    <div
      ref={containerRef}
      className="flex-1 overflow-auto relative pdf-scroll-container"
      style={{
        background: 'var(--canvas)',
        position: 'relative',
        // Browser handles panning; two-finger pinch reaches our JS handler
        touchAction: 'pan-x pan-y',
      }}
      // Click on empty space (canvas / background) deselects. In select mode
      // the annotation layer is pointer-transparent, so this is the only
      // element that hears the click; overlays stop propagation themselves.
      onClick={() => {
        if (useUIStore.getState().activeTool === 'select') {
          useAnnotationsStore.getState().selectAnnotation(null)
        }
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

      {/* Pages */}
      <div
        className="pdf-pages-container"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          minHeight: '100%'
        }}
      >
        {renderPages()}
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
      <button type="button" className="drop" onClick={() => input.current?.click()}>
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
