import React, { memo, useEffect, useRef, useState } from 'react'
import { renderPage } from '../../render/pages'
import { usePDFStore, useUIStore } from '../../store'
import { Links, Ribbon } from '../../read/Contents'
import { Found } from '../../read/Search'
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
        <Found pageIndex={pageIndex} width={width} height={height} zoom={zoom} />
        <Links pageIndex={pageIndex} zoom={zoom} />
        <Ribbon pageIndex={pageIndex} />
        <FormLayer {...layer} />
        <FileNotes pageIndex={pageIndex} zoom={zoom} />
        <DecorationsLayer {...layer} />
        <Stage pageIndex={pageIndex} width={width} height={height} zoom={zoom} />
      </>}
    </div>
  )
})
