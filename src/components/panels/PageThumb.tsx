import React, { useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { paintObjects } from '../../edit/paint'
import { renderThumbnail } from '../../render/pages'
import { useAnnotationsStore, usePDFStore } from '../../store'
import type { Annotation } from '../../store/types'

/** A small picture of a page, drawn when it comes near the screen, and again when the document is rebuilt or the page turned. */
export const PageThumb: React.FC<{ pdfDoc: any; pageIndex: number; rotation: number; /** Drawn at, crisp when the card scales it */ width?: number }> = ({ pdfDoc, pageIndex, rotation, width = 260 }) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    // Whether it is drawn belongs to this document and this turn of the page
    let drawn = false
    const observer = new IntersectionObserver(entries => {
      if (drawn || !entries.some(e => e.isIntersecting)) return
      drawn = true
      renderThumbnail(pdfDoc, pageIndex, canvas.current!, width, rotation)
    }, { rootMargin: '300px' })
    observer.observe(canvas.current!)
    return () => observer.disconnect()
  }, [pdfDoc, pageIndex, rotation, width])
  const own = useAnnotationsStore(useShallow(s => s.annotations.filter(a => a.pageIndex === pageIndex)))
  return (
    <span style={{ ...LAY, position: 'relative' }}>
      <canvas ref={canvas} style={LAY} />
      {own.length > 0 && <Added objects={own} pageIndex={pageIndex} width={width} />}
    </span>
  )
}
const LAY: React.CSSProperties = { display: 'block', width: '100%', height: '100%', objectFit: 'contain' }

/** What was put on the page, over the small picture of it. Drawn once the hand has rested. */
const Added: React.FC<{ objects: Annotation[]; pageIndex: number; width: number }> = ({ objects, pageIndex, width }) => {
  const canvas = useRef<HTMLCanvasElement>(null), size = usePDFStore(s => s.pageInfos[pageIndex]), first = useRef(true)
  const w = size?.width ?? 595, h = size?.height ?? 842
  useEffect(() => {
    let live = true
    const draw = async () => {
      // Drawn aside, so that what is seen changes at once
      const next = document.createElement('canvas'), scale = width / w
      next.width = width
      next.height = Math.round(h * scale)
      await paintObjects(next, objects, scale)
      const el = canvas.current
      if (!live || !el) return
      el.width = next.width
      el.height = next.height
      el.getContext('2d')!.drawImage(next, 0, 0)
    }
    const soon = setTimeout(draw, first.current ? 60 : 500)
    first.current = false
    return () => { live = false; clearTimeout(soon) }
  }, [objects, w, h, width])
  return <canvas ref={canvas} data-added aria-hidden style={{ ...LAY, position: 'absolute', inset: 0, pointerEvents: 'none' }} />
}
