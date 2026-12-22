import type { Point, Rect } from '../store/types'
import { groupIntoLines, pageRuns, type PageRuns } from '../utils/textEdit'

/** The words of a page, line by line, for marking them. */
export interface TextLine { rect: Rect; rtl: boolean; /** Left to right, whatever the language */ words: Array<[number, number]> }

interface Read { raw: PageRuns; lines: TextLine[] }
const pages = new WeakMap<object, Map<number, Read | Promise<Read>>>()
const kept = (pdfDoc: object) => pages.get(pdfDoc) ?? pages.set(pdfDoc, new Map()).get(pdfDoc)!

/** The text of the page, if it was read already. */
export const known = (pdfDoc: object | null, page: number): Read | null => {
  const got = pdfDoc && kept(pdfDoc).get(page)
  return got && !(got instanceof Promise) ? got : null
}
export const knownLines = (pdfDoc: object | null, page: number) => known(pdfDoc, page)?.lines ?? null

export function readText(pdfDoc: object, page: number): Promise<Read> {
  const all = kept(pdfDoc), got = all.get(page)
  if (got) return Promise.resolve(got)
  const reading = pageRuns(pdfDoc, page).catch(() => ({ runs: [], painted: 0 }))
    .then(raw => { const read = { raw, lines: raw.runs.length ? groupIntoLines(raw.runs).map(toLine) : [] }; all.set(page, read); return read })
  all.set(page, reading)
  return reading
}

let pen: CanvasRenderingContext2D | null = null
const HEBREW = /[֐-׿؀-ۿ]/

function toLine({ runs, rect }: ReturnType<typeof groupIntoLines>[number]): TextLine {
  const rtl = HEBREW.test(runs.map(r => r.str).join(''))
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = '100px Arial, sans-serif'
  const words: Array<[number, number]> = []
  for (const r of runs) {
    // A run says how wide it is, not where its words are; the letters' usual
    // widths, stretched to fit, put the gaps where they belong
    const back = HEBREW.test(r.str), k = r.width / (pen.measureText(r.str).width || 1)
    for (const m of r.str.matchAll(/\S+/g)) {
      const from = pen.measureText(r.str.slice(0, m.index)).width * k
      const to = pen.measureText(r.str.slice(0, m.index + m[0].length)).width * k
      words.push(back ? [r.x + r.width - to, r.x + r.width - from] : [r.x + from, r.x + to])
    }
  }
  words.sort((a, b) => a[0] - b[0])
  // A word is often cut into several runs
  const joined: Array<[number, number]> = []
  for (const w of words) {
    const last = joined[joined.length - 1]
    if (last && w[0] - last[1] < rect.height * 0.1) last[1] = Math.max(last[1], w[1])
    else joined.push([...w])
  }
  return { rect, rtl, words: joined }
}

const middle = (l: TextLine) => l.rect.y + l.rect.height / 2

export function lineAt(lines: TextLine[], p: Point, slack = 0.35): TextLine | null {
  let best: TextLine | null = null, near = Infinity
  for (const l of lines) {
    const dx = Math.max(l.rect.x - p.x, p.x - l.rect.x - l.rect.width, 0)
    const dy = Math.max(l.rect.y - p.y, p.y - l.rect.y - l.rect.height, 0)
    if (dx > l.rect.height * 1.5 || dy > l.rect.height * slack) continue
    const d = Math.abs(p.y - middle(l)) + dx
    if (d < near) { near = d; best = l }
  }
  return best
}

/** The part of a line between two places on it, in whole words. */
function part(l: TextLine, a: number, b: number): Rect | null {
  const from = Math.min(a, b), to = Math.max(a, b)
  const hit = l.words.filter(([x0, x1]) => x1 > from && x0 < to)
  if (!hit.length) return null
  return { x: hit[0][0], width: hit[hit.length - 1][1] - hit[0][0], y: l.rect.y, height: l.rect.height }
}

/**
 * The text between where the pointer went down and where it is, the way every
 * reader selects it: the rest of the first line, whole lines, the start of the
 * last. Hebrew lines start on the right.
 */
export function textBetween(lines: TextLine[], from: Point, to: Point): Rect[] {
  const start = lineAt(lines, from)
  if (!start) return []
  // Past the end of the text, the nearest line of it is meant
  const column = lines.filter(l => l.rect.x < start.rect.x + start.rect.width && start.rect.x < l.rect.x + l.rect.width || inSpan(l, to.x))
  let end = start, near = Infinity
  for (const l of column) {
    const d = Math.max(l.rect.y - to.y, to.y - l.rect.y - l.rect.height, 0) * 4 + Math.max(l.rect.x - to.x, to.x - l.rect.x - l.rect.width, 0) + Math.abs(middle(l) - to.y) * 0.01
    if (d < near) { near = d; end = l }
  }
  if (end === start) { const p = part(start, from.x, from.x === to.x ? to.x + 0.01 : to.x); return p ? [p] : [] }
  const down = middle(end) > middle(start)
  const [first, last, a, b] = down ? [start, end, from.x, to.x] : [end, start, to.x, from.x]
  const FAR = 1e6
  const out = [part(first, a, first.rtl ? -FAR : FAR)]
  const left = Math.min(first.rect.x, last.rect.x), right = Math.max(first.rect.x + first.rect.width, last.rect.x + last.rect.width)
  for (const l of lines) {
    if (l === first || l === last || middle(l) <= middle(first) + 1 || middle(l) >= middle(last) - 1) continue
    if (l.rect.x < right && left < l.rect.x + l.rect.width) out.push(part(l, -FAR, FAR))
  }
  out.push(part(last, last.rtl ? FAR : -FAR, b))
  return out.filter((r): r is Rect => !!r)
}
const inSpan = (l: TextLine, x: number) => x >= l.rect.x && x <= l.rect.x + l.rect.width
