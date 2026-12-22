import React, { useEffect, useRef } from 'react'
import { animate } from 'motion/react'
import { usePDFStore } from '../store'
import { useLibrary } from '../store/library'
import { calm, glide } from '../ui/motion'

/**
 * The tapped picture of a document grows into its page. It starts at once, on
 * a guess of where the page will be, bends towards the real page when that is
 * known, and steps aside when the page is drawn.
 */
export const Hero: React.FC = () => {
  const { hero, setHero } = useLibrary()
  const ref = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!hero || !el) return
    if (calm()) { setHero(null); return }
    const ratio = el.naturalWidth ? el.naturalHeight / el.naturalWidth : 1.414
    const { from } = hero
    const width = from.width
    Object.assign(el.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${width}px`, height: `${width * ratio}px` })

    let running: ReturnType<typeof animate> | null = null
    let aimed = ''
    const aim = (left: number, top: number, w: number) => {
      const key = [left, top, w].map(Math.round).join()
      if (key === aimed) return
      aimed = key
      running?.stop()
      running = animate(el, { x: left - from.left, y: top - from.top, scale: w / width }, glide)
    }
    const started = performance.now()
    let frame = 0
    const follow = () => {
      const view = document.querySelector('.pdf-scroll-container')?.getBoundingClientRect()
      const page = document.getElementById(`page-${usePDFStore.getState().currentPage}`)
      const r = page?.getBoundingClientRect()
      const phone = window.innerWidth < 768
      if (r?.width) aim(r.left, Math.max(r.top, view?.top ?? 0), r.width)
      else if (view) {
        const w = phone ? view.width - 16 : Math.min(595, view.width - 48)
        aim(view.left + (view.width - w) / 2, view.top + (phone ? 84 : 24), w)
      }
      const drawn = page?.querySelector('.pdf-canvas[data-drawn]')
      if ((drawn && performance.now() - started > 320) || performance.now() - started > 5000) {
        el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' }).finished.then(() => setHero(null), () => {})
        return
      }
      frame = requestAnimationFrame(follow)
    }
    frame = requestAnimationFrame(follow)
    return () => { cancelAnimationFrame(frame); running?.stop() }
  }, [hero, setHero])

  return hero && <img ref={ref} className="hero-img" src={hero.src} alt="" style={{ transformOrigin: '0 0', left: hero.from.left, top: hero.from.top, width: hero.from.width }} />
}
