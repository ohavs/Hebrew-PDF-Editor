import type { Rect } from '../store/types'
import type { Line, Run } from '../utils/textEdit'

/** What a reader sees as a line, in the order it is read and not in the order it was printed. */
export type Way = 'rtl' | 'ltr'
export interface Piece { str: string; x: number; width: number; size: number; way: Way | null; /** Where in the text of the line it begins */ at: number }
export interface ReadLine { rect: Rect; way: Way; pieces: Piece[]; text: string }

const HEBREW = /[֐-׿؀-ۿיִ-ﭏ]/g, LATIN = /[A-Za-zÀ-ɏЀ-ӿ]/g
const count = (s: string, what: RegExp) => s.match(what)?.length ?? 0
const wayOf = (s: string): Piece['way'] => count(s, HEBREW) ? 'rtl' : /[\p{L}\p{N}]/u.test(s) ? 'ltr' : null
/** A gap this wide, in heights of the line, is a space. */
const SPACE = 0.15

/** Letters printed one by one are one word all the same. */
function joined(runs: Run[]): Piece[] {
  const out: Piece[] = []
  for (const r of runs) {
    const last = out[out.length - 1], way = wayOf(r.str)
    if (last && last.way === way && way && Math.abs(last.size - (r.size ?? last.size)) < 0.5 && Math.abs(r.x - last.x - last.width) < r.height * SPACE / 2) {
      last.str = way === 'rtl' ? r.str + last.str : last.str + r.str
      last.width = Math.max(last.width, r.x + r.width - last.x)
    } else out.push({ str: r.str, x: r.x, width: r.width, size: r.size ?? r.height * 0.8, way, at: 0 })
  }
  return out
}

const between = (a: { x: number; width: number }, b: { x: number; width: number }) => Math.max(b.x - a.x - a.width, a.x - b.x - b.width)
const spread = (pieces: Piece[]) => { const x = Math.min(...pieces.map(p => p.x)); return { x, width: Math.max(...pieces.map(p => p.x + p.width)) - x } }

/** The pieces of a line stand from left to right; a Hebrew line is read the other way, and the English and the numbers in it are not. */
export function readLine({ runs, rect }: Line, page?: Way): ReadLine {
  const seen = joined([...runs].sort((a, b) => a.x - b.x)), all = runs.map(r => r.str).join('')
  const hebrew = count(all, HEBREW), latin = count(all, LATIN)
  // With much of both, by the rest of the page, or by where it begins
  const way = hebrew && (hebrew >= latin || (hebrew * 3 >= latin && (page === 'rtl' || [...seen].reverse().find(p => p.way)?.way === 'rtl'))) ? 'rtl' : 'ltr'
  if (way === 'rtl') seen.reverse()
  // A sign between two English words belongs with them; any other goes with the line
  const ways = seen.map((p, i) => {
    if (p.way) return p.way
    const before = seen.slice(0, i).reverse().find(q => q.way)?.way, after = seen.slice(i + 1).find(q => q.way)?.way
    return before && before === after ? before : way
  })
  const parts: Array<{ way: Way; pieces: Piece[] }> = []
  seen.forEach((p, i) => {
    const last = parts[parts.length - 1]
    if (last?.way === ways[i]) last.pieces.push(p)
    else parts.push({ way: ways[i], pieces: [p] })
  })
  let text = ''
  parts.forEach((part, n) => {
    if (part.way !== way) part.pieces.reverse()
    part.pieces.forEach((p, i) => {
      const gap = i ? between(part.pieces[i - 1], p) : n ? between(spread(parts[n - 1].pieces), spread(part.pieces)) : 0
      if (gap > rect.height * SPACE && !/\s$/.test(text) && !/^\s/.test(p.str)) text += ' '
      p.at = text.length
      p.way = part.way
      text += p.str
    })
  })
  return { rect, way, pieces: parts.flatMap(p => p.pieces), text }
}

/** Which way most of a page is written. */
export const wayOfPage = (runs: Run[]): Way => { const all = runs.map(r => r.str).join(''); return count(all, HEBREW) > count(all, LATIN) ? 'rtl' : 'ltr' }

const middle = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1]

/** Apart wherever nothing crosses, going down the page or across it. */
function split(lines: ReadLine[], from: 'x' | 'y', least: number): ReadLine[][] {
  const size = from === 'x' ? 'width' : 'height', out: ReadLine[][] = []
  let end = -Infinity
  for (const l of [...lines].sort((a, b) => a.rect[from] - b.rect[from])) {
    if (l.rect[from] - end > least || !out.length) out.push([])
    out[out.length - 1].push(l)
    end = Math.max(end, l.rect[from] + l.rect[size])
  }
  return out
}

/** The order the lines of a page are read in: columns one after the other, tables row by row. */
export function inOrder(lines: ReadLine[]): ReadLine[] {
  const rtl = lines.filter(l => l.way === 'rtl').length * 2 >= lines.length
  const across = (list: ReadLine[]) => [...list].sort((a, b) => rtl ? b.rect.x - a.rect.x : a.rect.x - b.rect.x)
  const go = (list: ReadLine[], depth: number): ReadLine[] => {
    if (list.length < 2) return list
    const h = middle(list.map(l => l.rect.height))
    const columns = split(list, 'x', h * 0.6)
    // Columns of text have long lines, one under the other. Short ones side by side are a table.
    if (columns.length > 1 && columns.every(c => c.length > 1 && middle(c.map(l => l.rect.width)) > h * 7)) return (rtl ? columns.reverse() : columns).flatMap(c => go(c, depth + 1))
    // The boxes of lines overlap a little, so the measure is their middles
    const rows = split(list.map(l => ({ ...l, whole: l, rect: { ...l.rect, y: l.rect.y + l.rect.height * 0.3, height: l.rect.height * 0.4 } })), 'y', 0).map(r => r.map(l => (l as unknown as { whole: ReadLine }).whole))
    if (rows.length === 1 || depth > 12) return across(list)
    // Rows that belong to the same columns stay together: apart only where the shape of the page changes
    const blocks: ReadLine[][] = []
    for (const row of rows) {
      const last = blocks[blocks.length - 1]
      const wide = (l: ReadLine[]) => split(l, 'x', h * 0.6).length
      if (last && wide([...last, ...row]) === Math.max(wide(last), wide(row))) last.push(...row)
      else blocks.push([...row])
    }
    return blocks.length > 1 ? blocks.flatMap(b => go(b, depth + 1)) : rows.flatMap(across)
  }
  return go(lines, 0)
}
