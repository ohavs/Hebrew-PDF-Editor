import type { Rect } from '../store/types'
import type { Line, Run } from '../utils/textEdit'

/** What a reader sees as a line, in the order it is read and not in the order it was printed. */
export type Way = 'rtl' | 'ltr'
export interface Piece { str: string; x: number; width: number; size: number; way: Way | null; /** Where in the text of the line it begins */ at: number; look?: number }
export interface ReadLine { rect: Rect; way: Way; pieces: Piece[]; text: string }

const HEBREW = /[֐-׿؀-ۿ\ufb1d-\ufb4f]/g, LATIN = /[A-Za-zÀ-ɏЀ-ӿ]/g
const count = (s: string, what: RegExp) => s.match(what)?.length ?? 0
const wayOf = (s: string): Piece['way'] => count(s, HEBREW) ? 'rtl' : /[\p{L}\p{N}]/u.test(s) ? 'ltr' : null
/** A gap this wide, in heights of the line, is a space. */
const SPACE = 0.15

/** Signs of the fonts that hold only signs, which have no letters of their own */
const SIGNS: Record<string, string> = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf0a8': '□', '\uf06f': '□', '\uf071': '□', '\uf076': '❖', '\uf0e0': '→' }

/** A line of Hebrew that is mostly signs, as the lines of a form are, comes as if it were English: the words are whole, and their order is not. */
export function inHebrew(str: string, dir?: string): string {
  const s = str.replace(/[\uf06f\uf071\uf076\uf0a7\uf0a8\uf0b7\uf0d8\uf0e0\uf0fc]/g, c => SIGNS[c])
  if (dir !== 'ltr' || !count(s, HEBREW) || count(s, LATIN) > count(s, HEBREW)) return s
  const words = s.match(/[֐-׿؀-ۿ\ufb1d-\ufb4f]+(?:[^\p{L}\p{N}]*[֐-׿؀-ۿ\ufb1d-\ufb4f]+)*|[A-Za-zÀ-ɏЀ-ӿ\p{N}]+(?:[^\p{L}\p{N}]*[A-Za-zÀ-ɏЀ-ӿ\p{N}]+)*|[^\p{L}\p{N}]+/gu) ?? [s]
  return words.reverse().map(w => /[\p{L}\p{N}]/u.test(w) ? w : [...w].reverse().map(c => TURNED[c] ?? c).join('')).join('')
}

const TURNED: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' }

/** Letters printed one by one are one word all the same. */
function joined(runs: Run[]): Piece[] {
  const out: Piece[] = []
  for (const r of runs) {
    const last = out[out.length - 1], way = wayOf(r.str)
    if (last && last.way === way && last.look === r.look && way && Math.abs(last.size - (r.size ?? last.size)) < 0.5 && Math.abs(r.x - last.x - last.width) < r.height * SPACE / 2) {
      last.str = way === 'rtl' ? r.str + last.str : last.str + r.str
      last.width = Math.max(last.width, r.x + r.width - last.x)
    } else out.push({ str: r.str, x: r.x, width: r.width, size: r.size ?? r.height * 0.8, way, at: 0, look: r.look })
  }
  return out
}

/** A stop after an English word at the end of Hebrew is printed on its left, and so it seems to come before it. */
function apart(pieces: Piece[], page?: Way): Piece[] {
  if (page !== 'rtl' && !pieces.some(p => p.way === 'rtl')) return pieces
  return pieces.flatMap((p, i) => {
    // ב-1.3.2026: the hyphen is printed at the right of the number, and belongs to the letter before it
    const next = pieces[i + 1]
    if (p.way === 'ltr' && /[\p{L}\p{N}].*[-–]$/u.test(p.str) && next?.way === 'rtl' && between(p, next) < p.size * 0.1) {
      const width = p.width * 0.7 / p.str.length
      return [{ ...p, str: p.str.slice(0, -1), width: p.width - width }, { ...p, str: p.str.slice(-1), x: p.x + p.width - width, width, way: null }]
    }
    const stop = p.way === 'ltr' && /^[.,:;!?]+(?=[A-Za-z])/.exec(p.str)
    if (!stop) return [p]
    const width = p.width * stop[0].length * 0.5 / Math.max(1, p.str.length)
    return [{ ...p, str: stop[0], width, way: null }, { ...p, str: p.str.slice(stop[0].length), x: p.x + width, width: p.width - width }]
  })
}

const between = (a: { x: number; width: number }, b: { x: number; width: number }) => Math.max(b.x - a.x - a.width, a.x - b.x - b.width)
const spread = (pieces: Piece[]) => { const x = Math.min(...pieces.map(p => p.x)); return { x, width: Math.max(...pieces.map(p => p.x + p.width)) - x } }

/** In Hebrew a bracket is printed turned over, and many files say what was printed. It opens before a word and closes after one, so one that does the opposite was turned. */
function turnedBrackets(text: string, pieces: Piece[]): boolean {
  let turned = 0
  for (const p of pieces) if (p.way === 'rtl') for (let i = p.at; i < p.at + p.str.length; i++) {
    const c = text[i]
    if (!'()[]{}'.includes(c)) continue
    const before = /[\p{L}\p{N}%"'״׳.!?]/u.test(text[i - 1] ?? ' '), after = /[\p{L}\p{N}"'״׳]/u.test(text[i + 1] ?? ' ')
    if (before !== after) turned += before === '([{'.includes(c) ? 1 : -1
  }
  return turned > 0
}

/** The pieces of a line stand from left to right; a Hebrew line is read the other way, and the English and the numbers in it are not. */
export function readLine({ runs, rect }: Line, page?: Way): ReadLine {
  const seen = apart(joined([...runs].sort((a, b) => a.x - b.x)), page), all = runs.map(r => r.str).join('')
  const hebrew = count(all, HEBREW), latin = count(all, LATIN)
  // With much of both, by the rest of the page, or by where it begins
  const begins = [...seen].reverse().find(p => p.way)?.way === 'rtl', stopped = page === 'rtl' && seen.length > 1 && !seen[0].way && /^[.,:;!?]+$/.test(seen[0].str) && seen[1].x - seen[0].x - seen[0].width < rect.height * 0.06
  // A price has no letters. Between a number and a sign that stands apart from it, the page tells which is first
  const price = page === 'rtl' && !hebrew && !latin && seen.some((p, i) => !p.way && [seen[i - 1], seen[i + 1]].some(q => q?.way && between(p, q) > rect.height * SPACE))
  const way = (hebrew && (hebrew >= latin || (page === 'rtl' ? begins || hebrew * 3 >= latin : begins && hebrew * 3 >= latin))) || stopped || price ? 'rtl' : 'ltr'
  if (way === 'rtl') seen.reverse()
  // A sign between two English words belongs with them; any other goes with the line
  // but not a bracket with Hebrew between it and its other half
  const holds = (i: number) => {
    for (const [open, step] of [['(', 1], [')', -1], ['[', 1], [']', -1]] as const) if (seen[i].str.includes(open)) {
      const on = step * (way === 'rtl' ? -1 : 1), half = TURNED[open]
      for (let j = i + on, k = 0; j >= 0 && j < seen.length && k < 40; j += on, k++) {
        const { str } = seen[j], at = on > 0 ? str.indexOf(half) : str.lastIndexOf(half)
        // The other half may come together with the word next to it
        if (at >= 0) { if (seen[j].way === way && count(on > 0 ? str.slice(0, at) : str.slice(at + 1), HEBREW)) return true; break }
        if (seen[j].way === way) return true
      }
    }
    return false
  }
  const ways = seen.map((p, i) => {
    if (p.way) return p.way
    if (way === 'rtl' && holds(i)) return way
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
      const last = i ? part.pieces[i - 1] : n ? parts[n - 1].pieces[parts[n - 1].pieces.length - 1] : p
      const gap = i ? between(part.pieces[i - 1], p) : n ? between(spread(parts[n - 1].pieces), spread(part.pieces)) : 0
      // The space after small letters is as wide as theirs
      if (gap > Math.min(rect.height * SPACE, Math.min(last.size, p.size) * 0.2) && !/\s$/.test(text) && !/^\s/.test(p.str)) text += ' '
      p.at = text.length
      p.way = part.way
      text += p.str
    })
  })
  const pieces = parts.flatMap(p => p.pieces)
  if (turnedBrackets(text, pieces)) for (const p of pieces) if (p.way === 'rtl') {
    p.str = p.str.replace(/[()[\]{}<>«»]/g, c => TURNED[c])
    text = text.slice(0, p.at) + p.str + text.slice(p.at + p.str.length)
  }
  return { rect, way, pieces, text }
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
