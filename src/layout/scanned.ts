import { paperOf } from '../ocr/ground'
import { withoutRules } from '../ocr/rules'
import type { Rect } from '../store/types'
import type { Run } from '../utils/textEdit'
import type { Drawn, Face, Ink, Letters } from './drawn'
import { barsOn, coloursUnder, picturesOn } from './marks'
import { apiece, coloursOf, HEBREW, measured, placed, plain, styleOf, type Sheet } from './strokes'
import { widthsOf } from './widths'

/** What a scanned page is seen to be made of, where its words were read: the same things that a page which was printed says of itself. */
export interface Seen { runs: Run[]; drawn: Drawn; faces: Map<Run, Face>; letters: Map<string, Letters>; /** How far its lines are from level, in degrees */ lean: number }
export type CanvasOf = (width: number, height: number) => any

/** Draws a page as if its lines were level. `at`: the part of it to draw. */
export async function drawLevel(page: any, rotation: number, lean: number, scale: number, at: Rect, canvasOf: CanvasOf): Promise<{ canvas: any; ctx: any }> {
  const width = Math.max(1, Math.round(at.width * scale)), height = Math.max(1, Math.round(at.height * scale)), canvas = canvasOf(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true }), whole = page.getViewport({ scale: 1, rotation })
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  const a = -lean * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), x = (whole.width / 2 - at.x) * scale, y = (whole.height / 2 - at.y) * scale
  await page.render({ canvasContext: ctx, canvas, viewport: page.getViewport({ scale, rotation, offsetX: -at.x * scale, offsetY: -at.y * scale }), intent: 'print', ...lean ? { transform: [c, s, -s, c, x - c * x + s * y, y - s * x - c * y] } : {} }).promise
  return { canvas, ctx }
}

/** How far from level the lines of a picture are, in degrees: where its rows are the most apart from each other. */
export function leanOf({ data, width: w, height: h }: { data: Uint8ClampedArray; width: number; height: number }, dark: number): number {
  const xs: number[] = [], ys: number[] = [], step = Math.max(1, Math.round(Math.sqrt(w * h / 1.2e6)))
  // Where something dark ends: the feet of letters stand on a line, and a dark picture has few of them
  for (let y = step; y < h - step; y += step) for (let x = step; x < w; x += step) { const i = (y * w + x) * 4, under = i + step * w * 4; if (data[i + 1] < dark && data[under + 1] >= dark) { xs.push(x - w / 2); ys.push(y) } }
  if (xs.length < 300) return 0
  const bins = new Float64Array(Math.ceil(h * 1.2) + 4), score = (deg: number) => {
    bins.fill(0)
    const t = Math.tan(deg * Math.PI / 180), more = h * 0.1
    for (let i = 0; i < xs.length; i++) { const y = ys[i] - xs[i] * t + more; if (y >= 0 && y < bins.length) bins[y | 0]++ }
    let sum = 0
    for (let i = 1; i < bins.length; i++) { const v = bins[i] + bins[i - 1]; sum += v * v }
    return sum
  }
  let best = 0, most = score(0)
  const level = most, search = (from: number, to: number, by: number) => { for (let d = from; d <= to + 1e-9; d += by) { const s = score(d); if (s > most) { most = s; best = d } } }
  search(-3, 3, 0.25)
  search(best - 0.2, best + 0.2, 0.05)
  return most > level * 1.03 ? Math.round(best * 100) / 100 : 0
}

/** `read`: the words that were found in the picture. `inks`: where each was written, one by one. */
export async function seenOn(page: any, rotation: number, read: Run[], inks: Ink[], canvasOf: CanvasOf): Promise<Seen> {
  const { width, height } = page.getViewport({ scale: 1, rotation }), k = Math.min(3, Math.sqrt(12e6 / (width * height)))
  const look = async (lean: number) => { const { canvas, ctx } = await drawLevel(page, rotation, lean, k, { x: 0, y: 0, width, height }, canvasOf), W: number = canvas.width, H: number = canvas.height, data: Uint8ClampedArray = ctx.getImageData(0, 0, W, H).data; canvas.width = canvas.height = 0; return { data, width: W, height: H } }
  let picture = await look(0)
  const lean = leanOf(picture, paperOf(picture).tone - 70)
  if (lean) picture = await look(lean)
  const { tone: paper, color: white } = paperOf(picture), sheet: Sheet = { data: picture.data, left: withoutRules(picture).picture.data, W: picture.width, H: picture.height, k, white, paper }

  const words = measured(placed(read.flatMap(r => apiece(r, inks)), sheet, -lean * Math.PI / 180, width, height), sheet), style = styleOf(words), { serif, bold, sizeOf, wide } = style
  const { fills, pictures } = coloursUnder(sheet, words), bars = barsOn(sheet, words, fills), { art, gone } = picturesOn(sheet, words, style, bars, fills, pictures), colours = coloursOf(words)

  // A typeface that no computer has is written in one that all have, as wide as it was
  const fits = [false, true].every(he => !wide(he) || Math.abs(wide(he) - 1) < 0.03), name = fits ? plain(serif) : serif ? 'Scanned Serif' : 'Scanned Sans', letters = new Map<string, Letters>()
  if (!fits) {
    const own: Letters = new Map(), table = widthsOf(plain(serif), false)!
    for (const w of words) for (const c of w.run.str) { const l = own.get(c); if (l) l.n++; else if (table.has(c)) own.set(c, { wide: table.get(c)! * (wide(HEBREW.test(c)) || 1), n: 1 }) }
    letters.set(name, own)
  }
  const level = (b: { x0: number; x1: number; y0: number; y1: number }) => b.x1 - b.x0 >= b.y1 - b.y0, runs: Run[] = [], faces = new Map<Run, Face>()
  const drawn: Drawn = { across: bars.filter(level), down: bars.filter(b => !level(b)), fills, inks: [], hidden: [], unseen: [], art, flat: 0, aslant: [], spaces: 0, narrow: 0, letters: new Map() }
  for (const w of words) {
    if (gone.has(w)) continue
    const size = sizeOf(w.line), r: Run = { ...w.run, size, y: w.run.baseline - size * 0.95, height: size * 1.2, font: undefined }
    runs.push(r)
    drawn.flat += w.letters
    drawn.inks.push({ x0: r.x, x1: r.x + r.width, y: r.baseline, color: colours.get(w)!, spaces: 0, more: 0, size })
    faces.set(r, { name, bold: bold.has(w), italic: false, serif, natural: 1.15, drop: 0.21 })
  }
  return { runs, drawn, faces, letters, lean }
}
