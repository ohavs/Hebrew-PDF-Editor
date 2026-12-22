import { useEffect, useRef } from 'react'
import type { InkStyle, Point } from './engine'
import { perf } from './perf'

interface Props {
  width: number
  height: number
  zoom: number
  style: InkStyle
  onStroke: (points: Point[]) => Promise<void>
}

/** Trace the same curve the engine writes to the file. */
function trace(ctx: CanvasRenderingContext2D, points: Point[], style: InkStyle) {
  const first = points[0]
  if (!first) return
  ctx.strokeStyle = `rgb(${style.color.join(' ')} / ${style.opacity})`
  ctx.lineWidth = style.width
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(...first)
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i]!
    const [nx, ny] = points[i + 1]!
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2)
  }
  ctx.lineTo(...points[points.length - 1]!)
  ctx.stroke()
}

export function InkLayer({ width, height, zoom, style, onStroke }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<{ points: Point[]; style: InkStyle }[]>([])
  const active = useRef<number | null>(null)
  const frame = useRef(0)
  const newest = useRef(0)

  const paint = () => {
    frame.current = 0
    const el = canvas.current
    const ctx = el?.getContext('2d', { desynchronized: true })
    if (!el || !ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, el.width, el.height)
    const scale = el.width / width
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    for (const s of strokes.current) trace(ctx, s.points, s.style)
    if (newest.current) {
      perf.inkDrawn(performance.now() - newest.current)
      newest.current = 0
    }
  }
  const schedule = () => { frame.current ||= requestAnimationFrame(paint) }

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const ratio = Math.min(window.devicePixelRatio, 2)
    el.width = Math.round(width * zoom * ratio)
    el.height = Math.round(height * zoom * ratio)
    schedule()
  }, [width, height, zoom])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const add = (e: React.PointerEvent) => {
    const stroke = strokes.current.at(-1)
    if (!stroke) return
    const box = e.currentTarget.getBoundingClientRect()
    const native = e.nativeEvent
    const events = native.getCoalescedEvents?.() ?? []
    for (const p of events.length ? events : [native]) {
      const x = (p.clientX - box.left) * (width / box.width)
      const y = (p.clientY - box.top) * (height / box.height)
      const last = stroke.points.at(-1)
      // Sub-pixel jitter adds weight to the file and nothing to the line
      if (!last || Math.hypot(x - last[0], y - last[1]) * zoom > 0.75) stroke.points.push([x, y])
    }
    newest.current = native.timeStamp
    schedule()
  }

  const finish = async (e: React.PointerEvent) => {
    if (active.current !== e.pointerId) return
    active.current = null
    const stroke = strokes.current.at(-1)
    if (!stroke) return
    const started = performance.now()
    // The preview stays until the page image that contains it has arrived
    try {
      await onStroke(stroke.points)
      perf.strokeSaved(performance.now() - started)
    } finally {
      strokes.current = strokes.current.filter(s => s !== stroke)
      schedule()
    }
  }

  return (
    <canvas
      ref={canvas}
      className="ink"
      style={style.multiply ? { mixBlendMode: 'multiply' } : undefined}
      onPointerDown={e => {
        if (active.current !== null || e.button !== 0) return
        active.current = e.pointerId
        e.currentTarget.setPointerCapture(e.pointerId)
        strokes.current.push({ points: [], style })
        add(e)
      }}
      onPointerMove={e => { if (active.current === e.pointerId) add(e) }}
      onPointerUp={finish}
      onPointerCancel={e => {
        if (active.current !== e.pointerId) return
        active.current = null
        strokes.current.pop()
        schedule()
      }}
    />
  )
}
