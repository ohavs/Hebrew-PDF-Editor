import React, { useEffect, useRef } from 'react'
import { renderThumbnail } from '../../render/pages'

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
  return <canvas ref={canvas} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain' }} />
}
