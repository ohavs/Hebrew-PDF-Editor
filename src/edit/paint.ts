import type { Annotation, Rect } from '../store/types'
import { arrowPath, boxPath, centre, ellipsePath, ends, strips, strokePath, svg, turnOf } from './geometry'
import { pictureOfStamp, STAMP_OPACITY } from './stamp'
import { beyond, needFont, pictureOfText } from './text'

const load = async (src: string) => { const img = new Image(); img.src = src; await img.decode(); return img }

/** Draws the objects of a page on a small picture of it, `scale` times its size. */
export async function paintObjects(canvas: HTMLCanvasElement, objects: Annotation[], scale: number) {
  const c = canvas.getContext('2d')!
  const lay = (img: CanvasImageSource, r: Rect, deg = 0, opacity = 1) => {
    const m = centre(r)
    c.save(); c.globalAlpha = opacity; c.translate(m.x, m.y); c.rotate(deg * Math.PI / 180); c.drawImage(img, -r.width / 2, -r.height / 2, r.width, r.height); c.restore()
  }
  const line = (d: string, o: { fill?: string; stroke?: string; width?: number; opacity?: number }) => {
    const p = new Path2D(d)
    c.save(); c.globalAlpha = o.opacity ?? 1; c.lineCap = c.lineJoin = 'round'
    if (o.fill && o.fill !== 'transparent') { c.fillStyle = o.fill; c.fill(p) }
    if (o.stroke && o.width) { c.strokeStyle = o.stroke; c.lineWidth = o.width; c.stroke(p) }
    c.restore()
  }
  const isMark = (a: Annotation) => a.type === 'highlight' || a.type === 'underline' || a.type === 'strikethrough'
  c.save()
  c.setTransform(scale, 0, 0, scale, 0, 0)
  for (const a of objects) if (a.type === 'textbox' && a.cover) line(svg(boxPath(a.cover.rect)), { fill: a.cover.color })
  c.globalCompositeOperation = 'multiply'
  for (const a of objects) if (isMark(a)) for (const r of strips(a as any)) line(svg(boxPath(r)), { fill: (a as any).color, opacity: (a as any).opacity })
  c.globalCompositeOperation = 'source-over'
  // One that cannot be drawn does not take the others with it
  for (const a of objects) try {
    if (a.type === 'textbox') { if (!a.gone && (a.content.trim() || a.backgroundColor || a.borderWidth)) { await needFont(a); const e = beyond(a), r = a.rect; lay(pictureOfText(a, Math.max(1, scale * 1.5), e), { x: r.x - e, y: r.y - e, width: r.width + e * 2, height: r.height + e * 2 }, turnOf(a), a.opacity ?? 1) } }
    else if (a.type === 'image' || a.type === 'signature') lay(await load(a.imageData), a.rect, turnOf(a), a.opacity ?? 1)
    else if (a.type === 'stamp') lay(pictureOfStamp(a), a.rect, turnOf(a), a.opacity ?? STAMP_OPACITY)
    else if (a.type === 'draw') line(svg(strokePath(a.points)), { stroke: a.color, width: a.strokeWidth, opacity: a.opacity })
    else if (a.type === 'shape') {
      const [p, q] = ends(a)
      if (a.shape === 'arrow') line(svg(arrowPath(p, q, a.strokeWidth)), { fill: a.strokeColor, opacity: a.opacity })
      else line(a.shape === 'line' ? svg([['M', p], ['L', q]]) : svg(a.shape === 'ellipse' ? ellipsePath(a.rect) : boxPath(a.rect)), { fill: a.shape === 'line' ? undefined : a.fillColor, stroke: a.strokeColor, width: a.strokeWidth, opacity: a.opacity })
    }
  } catch { /* the small picture goes without it */ }
  c.restore()
}
