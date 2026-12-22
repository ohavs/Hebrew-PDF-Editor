import type { Point, Rect } from '../store/types'
import type { ReadLine, Way } from './order'

/** Where a letter stands on its line, and whether the next one is to the left of it. */
interface Letter { from: number; to: number; back: boolean }

const HEB = '\\u0590-\\u05ff\\u0600-\\u06ff\\ufb1d-\\ufdff\\ufe70-\\ufeff'
/** What runs the other way inside a Hebrew stretch: English up to its last letter, and each number by itself. */
const FORWARD = new RegExp(`[^${HEB}\\P{L}](?:[^${HEB}]*[^${HEB}\\P{L}]|[^${HEB}]*\\d)?|[₪$€]?\\d+(?:[.,:/+-]\\d+)*[%₪$€]?`, 'gu')
const BACK = new RegExp(`[${HEB}](?:[^\\p{L}\\d]*[${HEB}]+)*`, 'gu')

/** Cut where the direction turns, in the order of the text. */
function stretches(str: string, way: Way): Array<{ start: number; end: number; back: boolean }> {
  const back = way === 'rtl', out: ReturnType<typeof stretches> = []
  let at = 0
  for (const m of str.matchAll(back ? FORWARD : BACK)) {
    if (m.index > at) out.push({ start: at, end: m.index, back })
    out.push({ start: m.index, end: at = m.index + m[0].length, back: !back })
  }
  if (at < str.length) out.push({ start: at, end: str.length, back })
  return out
}

let pen: CanvasRenderingContext2D | null = null
const wide = (s: string) => pen!.measureText(s).width

const kept = new WeakMap<ReadLine, Letter[]>()
/** A page says how wide a run is and not where its letters are; their usual widths, stretched to fit, put them close enough. */
export function lettersOf(line: ReadLine): Letter[] {
  const done = kept.get(line)
  if (done) return done
  if (!pen) { pen = document.createElement('canvas').getContext('2d')!; pen.font = '100px Arial, sans-serif' }
  const out: Letter[] = []
  for (const p of line.pieces) {
    // A run of both languages goes the way of its line
    const way: Way = /\p{Script=Latin}/u.test(p.str) && new RegExp(`[${HEB}]`).test(p.str) ? line.way : p.way ?? line.way
    const cut = stretches(p.str, way).map(s => ({ ...s, width: wide(p.str.slice(s.start, s.end)) }))
    const k = p.width / (cut.reduce((sum, s) => sum + s.width, 0) || 1)
    let x = way === 'rtl' ? p.x + p.width : p.x
    for (const { start, end, back, width } of cut) {
      const left = way === 'rtl' ? x - width * k : x
      let was = 0
      for (let i = start; i < end; i++) {
        const now = i === end - 1 ? width : Math.max(was, wide(p.str.slice(start, i + 1)))
        out[p.at + i] = back ? { from: left + (width - now) * k, to: left + (width - was) * k, back } : { from: left + was * k, to: left + now * k, back }
        was = now
      }
      x = way === 'rtl' ? left : left + width * k
    }
  }
  // The spaces that are not printed but only left
  for (let i = 0; i < line.text.length; i++) if (!out[i]) { const b = out[i - 1], x = b ? b.back ? b.from : b.to : line.rect.x; out[i] = { from: x, to: x, back: line.way === 'rtl' } }
  kept.set(line, out)
  return out
}

/** The letter nearest to `x`. */
export function letterAt(line: ReadLine, x: number): number {
  let best = 0, near = Infinity
  lettersOf(line).forEach((l, i) => {
    const d = Math.max(l.from - x, x - l.to, 0) + (l.to > l.from ? 0 : 0.01)
    if (d < near) { near = d; best = i }
  })
  return best
}
/** Between which two letters `x` is. */
export function gapAt(line: ReadLine, x: number): number {
  const { rect, way, text } = line
  if (x <= rect.x) return way === 'rtl' ? text.length : 0
  if (x >= rect.x + rect.width) return way === 'rtl' ? 0 : text.length
  const i = letterAt(line, x), l = lettersOf(line)[i]
  return i + (x < (l.from + l.to) / 2 === l.back ? 1 : 0)
}
/** Where a selection that begins, or ends, at a place in the line has its edge. */
export function edgeAt(line: ReadLine, at: number, ends: boolean): number {
  const all = lettersOf(line), l = all[Math.max(0, Math.min(all.length - 1, ends ? at - 1 : at))]
  return l.back === ends ? l.from : l.to
}

/** What the letters from `a` until `b` cover. */
export function boxesOf(line: ReadLine, a: number, b: number): Rect[] {
  const { rect, text } = line
  if (a <= 0 && b >= text.length) return [rect]
  const out: Rect[] = []
  for (const l of lettersOf(line).slice(a, b).sort((p, q) => p.from - q.from)) {
    const last = out[out.length - 1]
    if (last && l.from - last.x - last.width < rect.height * 0.5) last.width = Math.max(last.width, l.to - last.x)
    else out.push({ x: l.from, y: rect.y, width: l.to - l.from, height: rect.height })
  }
  return out.filter(r => r.width > 0)
}

let words: Intl.Segmenter | null = null
/** The word a letter is part of. */
export function wordAt(text: string, i: number): [number, number] {
  words ??= new Intl.Segmenter('he', { granularity: 'word' })
  const all = words.segment(text), hit = all.containing(Math.min(i, text.length - 1))
  if (!hit) return [0, text.length]
  const next = !hit.segment.trim() && all.containing(hit.index + hit.segment.length), s = next || hit
  return [s.index, s.index + s.segment.length]
}

const middle = (l: ReadLine) => l.rect.y + l.rect.height / 2
const off = (v: number, from: number, size: number) => Math.max(from - v, v - from - size, 0)

/** The line that is pointed at. */
export function lineAt(lines: ReadLine[], p: Point, slack = 0.35): number {
  let best = -1, near = Infinity
  lines.forEach((l, i) => {
    const dx = off(p.x, l.rect.x, l.rect.width), dy = off(p.y, l.rect.y, l.rect.height)
    if (dx > l.rect.height * slack * 4 || dy > l.rect.height * slack) return
    const d = Math.abs(p.y - middle(l)) + dx
    if (d < near) { near = d; best = i }
  })
  return best
}
/** The line that is meant at a point which may be anywhere. `start` is where the marking began: its column comes first. */
export function lineNear(lines: ReadLine[], p: Point, start?: ReadLine): number {
  let best = -1, near = Infinity
  lines.forEach((l, i) => {
    const dx = off(p.x, l.rect.x, l.rect.width)
    if (dx && start && !(l.rect.x < start.rect.x + start.rect.width && start.rect.x < l.rect.x + l.rect.width)) return
    const d = off(p.y, l.rect.y, l.rect.height) * 30 + dx + Math.abs(middle(l) - p.y) * 0.01
    if (d < near) { near = d; best = i }
  })
  return best < 0 && start ? lineNear(lines, p) : best
}
