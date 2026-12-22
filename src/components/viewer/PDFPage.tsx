import React, { memo, useEffect, useRef, useState } from 'react'
import { renderPage } from '../../hooks/usePDF'
import { usePDFStore, useUIStore } from '../../store'
import { SelectionLayer } from '../../read/SelectionLayer'
import { FileNotes } from '../../edit/FileNotes'
import { Stage } from '../../edit/Stage'
import { DecorationsLayer } from './DecorationsLayer'
import { FormLayer } from '../../forms/FormLayer'
import { useBlank } from '../../forms/state'
import { UnpaintedMarksLayer } from './UnpaintedMarksLayer'

interface Props {
  pageIndex: number
  isVisible: boolean
  isCurrent: boolean
}

/** One page: its drawing, and everything that lies on it. A document has one of
 *  these for every page, so it listens only to what concerns its own. */
export const PDFPage = memo<Props>(({ pageIndex, isVisible, isCurrent }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pdfDoc = usePDFStore(s => s.pdfDoc)
  const zoom = usePDFStore(s => s.zoom)
  const width = usePDFStore(s => s.pageInfos[pageIndex]?.width ?? 595)
  const height = usePDFStore(s => s.pageInfos[pageIndex]?.height ?? 842)
  const rotation = usePDFStore(s => s.pageInfos[pageIndex]?.rotation ?? 0)
  // Nothing yet, something on the way, or the page itself
  const [drawn, setDrawn] = useState<'' | 'part' | 'whole'>('')

  // The wrapper and canvas CSS size follow natural × zoom synchronously, so
  // zoom feedback is instant (the old bitmap stretches) and the crisp
  // re-render swaps in underneath without any layout shift.
  const cssW = Math.round(width * zoom)
  const cssH = Math.round(height * zoom)

  const blank = useBlank(pageIndex)
  const has = useRef(false)
  const rank = useRef(0)
  rank.current = isCurrent ? 0 : 1
  useEffect(() => {
    if (!pdfDoc || !isVisible) return
    const canvas = canvasRef.current!
    const stop = new AbortController()
    // While the zoom is moving the old drawing is stretched; a new one is worth
    // starting only when it rests
    const wait = setTimeout(async () => {
      const done = await renderPage(pdfDoc, pageIndex, canvas, {
        zoom, rotation, rank: rank.current, signal: stop.signal, blank,
        onPart: has.current ? undefined : () => setDrawn(d => d || 'part'),
      })
      if (done) { has.current = true; setDrawn('whole') }
    }, has.current ? 120 : 0)
    return () => { clearTimeout(wait); stop.abort() }
  }, [pdfDoc, pageIndex, zoom, rotation, isVisible, blank])

  // Release the bitmap when the page scrolls out of the render window.
  // Setting width/height to 0 is what actually frees the backing store —
  // dropping the React node alone would keep it alive until GC, and long
  // documents accumulated every visited page at full resolution.
  useEffect(() => {
    if (!isVisible) return
    const canvas = canvasRef.current!
    return () => {
      canvas.width = canvas.height = 0
      has.current = false
      setDrawn('')
    }
  }, [isVisible, pdfDoc])

  const layer = { pageIndex, naturalWidth: width, naturalHeight: height, zoom }
  // The wrapper keeps its full size even when unrendered, so scroll height
  // and scroll position stay stable as pages recycle.
  return (
    <div id={`page-${pageIndex}`} className="pdf-page-wrapper" style={{ width: cssW, minHeight: cssH }}>
      {!drawn && isVisible && <div className="skeleton" style={{ position: 'absolute', inset: 0 }} />}
      <canvas ref={canvasRef} width={0} height={0} className="pdf-canvas" data-drawn={drawn === 'whole' || undefined} style={{ width: cssW, height: cssH }} />
      {isVisible && <SelectionLayer pageIndex={pageIndex} width={width} height={height} zoom={zoom} />}
      {isVisible && <>
        <UnpaintedMarksLayer {...layer} />
        <SearchHighlights pageIndex={pageIndex} zoom={zoom} />
        <FormLayer {...layer} />
        <FileNotes pageIndex={pageIndex} zoom={zoom} />
        <DecorationsLayer {...layer} />
        <Stage pageIndex={pageIndex} width={width} height={height} zoom={zoom} />
      </>}
    </div>
  )
})

/** Search-match highlights for this page (natural coords × zoom). */
const SearchHighlights: React.FC<{ pageIndex: number; zoom: number }> = ({ pageIndex, zoom }) => {
  const matches = useUIStore(s => s.searchMatches)
  const active = useUIStore(s => s.searchMatches[s.searchActiveIdx])
  const here = matches.filter(m => m.pageIndex === pageIndex)
  if (!here.length) return null

  return (
    <div style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none', zIndex: 9 }}>
      {here.map((m, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            left: m.rect.x * zoom - 2,
            top: m.rect.y * zoom - 2,
            width: m.rect.width * zoom + 4,
            height: m.rect.height * zoom + 4,
            background: m === active ? 'rgba(255,150,0,0.45)' : 'rgba(255,220,0,0.35)',
            outline: m === active ? '2px solid rgba(255,120,0,0.8)' : 'none',
            borderRadius: 3,
          }}
        />
      ))}
    </div>
  )
}
