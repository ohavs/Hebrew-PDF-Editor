import React, { useLayoutEffect, useRef, useState } from 'react'
import type { Rect } from '../store/types'
import { scroller } from './gestures'

/** Next to the selection, on the side where there is room. */
export const Beside: React.FC<{ box: Rect; zoom: number; width: number; below: number; /** Under it when there is room, and not over it */ under?: boolean; children: React.ReactNode }> = ({ box, zoom, width, below, under, children }) => {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const { x, y, width: w, height: h } = box
  useLayoutEffect(() => {
    const el = ref.current!, view = scroller().getBoundingClientRect(), page = el.offsetParent!.getBoundingClientRect()
    const top = y * zoom - el.offsetHeight - 14, bottom = (y + h) * zoom + below
    const fits = page.top + top > view.top + 4 && !(under && page.top + bottom + el.offsetHeight < view.bottom - 4)
    const left = x * zoom + w * zoom / 2 - el.offsetWidth / 2
    const min = Math.max(4, view.left - page.left + 4), max = Math.min(width, view.right - page.left) - el.offsetWidth - 4
    setAt({ left: Math.max(min, Math.min(max, left)), top: fits ? top : bottom })
  }, [x, y, w, h, zoom, width, below, under])
  return <div ref={ref} data-ui className="beside" style={at ?? { visibility: 'hidden' }}>{children}</div>
}
