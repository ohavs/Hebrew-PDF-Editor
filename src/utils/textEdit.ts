import type { Rect, Point } from '../store/types'

export interface EditableLine {
  /** Display coordinates at zoom 1, matching the annotation convention. */
  rect: Rect
  text: string
  fontSize: number
  rtl: boolean
  /** Where the letters stand, and the piece of the page that is most of the line */
  baseline: number
  index: number
  /** From the first letter to the last, without the room around them */
  from: number
  to: number
}

/** Two runs belong to the same line when their baselines are this close. */
const BASELINE_TOLERANCE = 3

/** Exported for tests: a single text run as pdf.js reports it, in display space. */
export interface Run {
  x: number
  y: number
  width: number
  height: number
  /** Where the letters stand */
  baseline: number
  /** Of the font */
  size?: number
  /** Which of the page's pieces of text this is, and its font there */
  index?: number
  font?: string
  str: string
}

/**
 * Every text run on a page, in display coordinates, alongside how many runs
 * the page actually painted. The two differ when a font ships without a
 * Unicode mapping: there is text on the page, but nothing readable comes back.
 */
export interface PageRuns { runs: Run[]; painted: number }
export async function pageRuns(pdfDoc: any, pageIndex: number): Promise<PageRuns> {
  const page = await pdfDoc.getPage(pageIndex + 1)
  const rotation = ((page.rotate || 0) % 360 + 360) % 360
  const viewport = page.getViewport({ scale: 1, rotation })
  const content = await page.getTextContent()
  page.cleanup?.()

  const runs: Run[] = []
  let painted = 0
  for (const [index, item] of (content.items as any[]).entries()) {
    if (typeof item.str !== 'string') continue
    painted++
    if (!item.str.trim()) continue
    const [a, b, c, d, x, y] = item.transform
    const size = Math.hypot(c, d) || Math.hypot(a, b) || 10
    const along = Math.hypot(a, b) || 1
    // The way the line runs and the way its letters stand, as the page is shown
    const at = (forward: number, up: number) => {
      const [vx, vy] = viewport.convertToViewportPoint(x + a / along * forward + c / size * up, y + b / along * forward + d / size * up)
      return { x: vx, y: vy }
    }
    const width = item.width || size
    const from = at(0, 0), to = at(width, 0)
    // Text that stands on its side is not something these tools can handle
    if (Math.abs(to.y - from.y) > Math.abs(to.x - from.x) * 0.2) continue
    const corners = [at(0, -size * 0.25), at(width, -size * 0.25), at(0, size), at(width, size)]
    const xs = corners.map(p => p.x), ys = corners.map(p => p.y)
    runs.push({
      x: Math.min(...xs), y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys),
      baseline: Math.max(from.y, to.y), size, index, font: item.fontName, str: item.str,
    })
  }
  return { runs, painted }
}

const isRtl = (s: string) => /[֐-׿؀-ۿ]/.test(s)

export type LineHit =
  | { kind: 'line'; line: EditableLine }
  /** The page carries no text at all — a scan, or images only. */
  | { kind: 'no-text-layer' }
  /**
   * There is text on the page, but its font ships no Unicode mapping, so no
   * reader — this one included — can tell which letters were painted.
   */
  | { kind: 'unreadable-text' }
  | { kind: 'miss' }

/** How far above or below a line still counts as pointing at it. */
const VERTICAL_SLACK = 0.6
/** ...and how far past its ends, for the ragged edge of a paragraph. */
const HORIZONTAL_SLACK = 24

export interface Line {
  runs: Run[]
  rect: Rect
}

/**
 * A gap this many times the text height means the runs belong to different
 * blocks — two columns, or a label and its value — rather than to one line.
 */
const COLUMN_GAP = 1.6

function measure(runs: Run[]): Rect {
  const left = Math.min(...runs.map(r => r.x))
  const right = Math.max(...runs.map(r => r.x + r.width))
  const top = Math.min(...runs.map(r => r.y))
  const bottom = Math.max(...runs.map(r => r.y + r.height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function groupIntoLines(runs: Run[]): Line[] {
  // Runs sharing a baseline sit on the same line…
  const bands: Run[][] = []
  for (const run of [...runs].sort((a, b) => a.baseline - b.baseline)) {
    const last = bands[bands.length - 1]
    if (last && Math.abs(last[0].baseline - run.baseline) <= BASELINE_TOLERANCE) last.push(run)
    else bands.push([run])
  }

  // …unless a wide gap separates them, in which case a two-column page would
  // otherwise come back as one line stretching across both columns
  const lines: Line[] = []
  for (const band of bands) {
    const ordered = band.sort((a, b) => a.x - b.x)
    let chunk: Run[] = [ordered[0]]
    for (const run of ordered.slice(1)) {
      const prev = chunk[chunk.length - 1]
      const gap = run.x - (prev.x + prev.width)
      if (gap > Math.max(prev.height, run.height) * COLUMN_GAP) {
        lines.push({ runs: chunk, rect: measure(chunk) })
        chunk = [run]
      } else {
        chunk.push(run)
      }
    }
    lines.push({ runs: chunk, rect: measure(chunk) })
  }
  return lines
}

export function toEditable(line: Line): EditableLine {
  const joined = line.runs.map(r => r.str).join('')
  const rtl = isRtl(joined)
  // Visual order is left to right; a right-to-left line reads the other way
  const ordered = [...line.runs].sort((a, b) => rtl ? b.x - a.x : a.x - b.x)
  const tallest = line.runs.reduce((a, b) => (a.height > b.height ? a : b))

  // Runs often arrive without the spaces between them — the gap on the page is
  // the space. Anything wider than a sliver counts as one, in visual order,
  // which for a right-to-left line means looking at the run to the left.
  let text = ''
  ordered.forEach((r, i) => {
    if (i > 0) {
      const prev = ordered[i - 1]
      const gap = rtl ? prev.x - (r.x + r.width) : r.x - (prev.x + prev.width)
      if (gap > r.height * 0.15 && !/\s$/.test(text) && !/^\s/.test(r.str)) text += ' '
    }
    text += r.str
  })

  const main = line.runs.reduce((a, b) => (a.width > b.width ? a : b))
  return {
    rect: line.rect,
    text: text.replace(/\s+/g, ' ').trim(),
    fontSize: main.size ? Math.round(main.size * 10) / 10 : Math.max(6, Math.round(tallest.height * 0.78)),
    rtl,
    baseline: main.baseline,
    index: main.index ?? -1,
    from: line.rect.x,
    to: line.rect.x + line.rect.width,
  }
}

/**
 * The line of existing text under a point, ready to be replaced.
 *
 * A PDF line is often several separate runs, so they are gathered by baseline
 * and read back in the direction the text runs — otherwise a Hebrew line comes
 * back inside out. Pointing is forgiving: a line's own box is only about one
 * font size tall, which at a phone's zoom is a handful of pixels, so a point
 * near a line still picks it.
 */
export function lineAtPoint({ runs, painted }: PageRuns, point: Point): LineHit {
  if (!runs.length) return { kind: painted ? 'unreadable-text' : 'no-text-layer' }

  const lines = groupIntoLines(runs)
  const inside = lines.find(l =>
    point.x >= l.rect.x - 2 && point.x <= l.rect.x + l.rect.width + 2 &&
    point.y >= l.rect.y - 2 && point.y <= l.rect.y + l.rect.height + 2)
  if (inside) return { kind: 'line', line: toEditable(inside) }

  // Nothing directly under the pointer: take the nearest line that is close
  // enough to have been aimed at
  let best: Line | null = null
  let bestDistance = Infinity
  for (const l of lines) {
    const slack = l.rect.height * VERTICAL_SLACK
    const withinBand = point.y >= l.rect.y - slack && point.y <= l.rect.y + l.rect.height + slack
    const withinSpan = point.x >= l.rect.x - HORIZONTAL_SLACK &&
      point.x <= l.rect.x + l.rect.width + HORIZONTAL_SLACK
    if (!withinBand || !withinSpan) continue
    const dy = Math.abs(point.y - (l.rect.y + l.rect.height / 2))
    if (dy < bestDistance) { bestDistance = dy; best = l }
  }
  return best ? { kind: 'line', line: toEditable(best) } : { kind: 'miss' }
}

/**
 * Text and background colours read from the rendered page.
 *
 * getTextContent carries no colour, so the pixels are the only source: the
 * most common one inside the line is the paper, and the one least like it is
 * the ink.
 */
export function sampleLineColors(
  canvas: HTMLCanvasElement,
  rect: Rect,
  naturalWidth: number,
): { text: string; background: string } {
  const fallback = { text: '#111111', background: '#ffffff' }
  if (!canvas.width || !naturalWidth) return fallback
  const scale = canvas.width / naturalWidth
  const x = Math.max(0, Math.floor(rect.x * scale))
  const y = Math.max(0, Math.floor(rect.y * scale))
  const w = Math.min(canvas.width - x, Math.ceil(rect.width * scale))
  const h = Math.min(canvas.height - y, Math.ceil(rect.height * scale))
  if (w <= 0 || h <= 0) return fallback

  let data: Uint8ClampedArray
  try {
    data = canvas.getContext('2d')!.getImageData(x, y, w, h).data
  } catch {
    return fallback // a tainted canvas is not worth failing the edit over
  }

  const hex = (c: number[]) => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')

  // Near-identical shades of paper count as one, and it is their true mean that
  // covers the old words: a patch that is almost white is seen on white
  const shades = new Map<number, [number, number, number, number]>()
  for (let i = 0; i < data.length; i += 4) {
    const key = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | data[i + 2] >> 4
    const s = shades.get(key)
    if (s) { s[0]++; s[1] += data[i]; s[2] += data[i + 1]; s[3] += data[i + 2] } else shades.set(key, [1, data[i], data[i + 1], data[i + 2]])
  }
  let most = [0, 255, 255, 255]
  shades.forEach(s => { if (s[0] > most[0]) most = s })
  const paper = most.slice(1).map(v => v / most[0])

  let ink = [17, 17, 17], far = -1
  shades.forEach(s => {
    const c = s.slice(1).map(v => v / s[0])
    const d = Math.hypot(c[0] - paper[0], c[1] - paper[1], c[2] - paper[2])
    if (d > far) { far = d; ink = c }
  })
  return { text: far < 24 ? fallback.text : hex(ink), background: hex(paper) }
}
