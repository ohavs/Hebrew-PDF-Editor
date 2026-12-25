import type { Ink } from './drawn'
import type { Run } from '../utils/textEdit'
import { heightsOf, widthsOf } from './widths'

/** A page that was scanned, as dots. `left`: without its lines */
export interface Sheet { data: Uint8ClampedArray; left: Uint8ClampedArray; W: number; H: number; /** Dots to a point */ k: number; /** The colour of its paper, and how light that is */ white: number[]; paper: number }

/** One word of a scan, and what its ink tells. Places are in dots, and `high` in points. */
export interface Word {
  run: Run; x0: number; x1: number; y0: number; y1: number; /** What it is written on, and in what */ ground: number[]; ink: number[]
  /** How far the ink is from its ground */ strength: number
  /** How thick its strokes are: all of them, those that lie and those that stand */ stroke: number; flat: number; steep: number
  /** How far over its line the ink begins, and how far under it it ends */ top: number; foot: number; high: number
  /** Which line it is of, and how many letters and digits it has */ line: number; letters: number
}
/** How the words of a page are written. */
export interface Style { serif: boolean; bold: Set<Word>; /** The size of each line */ size: Map<number, number>; /** The same, as one of the few sizes that a page has */ sizeOf: (line: number) => number; /** How wide letters are, next to a typeface that every computer has: Hebrew, or not. 0: there are none */ wide: (hebrew: boolean) => number }

const middle = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1]
/** The value that half of the weight is under */
export const heavy = (all: Array<[number, number]>) => { const s = all.filter(a => a[1] > 0).sort((a, b) => a[0] - b[0]); let left = s.reduce((n, a) => n + a[1], 0) / 2; for (const [v, w] of s) if ((left -= w) <= 0) return v; return s[s.length - 1]?.[0] }
export const apart = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))
export const HEBREW = /[\u05d0-\u05ea]/
/** How much thicker a scanner's softness makes a stroke look, in points */
const SOFT = 0.3

export const plain = (serif: boolean) => serif ? 'Times New Roman' : 'Arial'
/** How far over the line a word reaches, and how far under it, next to its size */
const reachOf = (text: string, serif: boolean) => { const h = heightsOf(plain(serif)); let top = 0, low = 0; for (const c of text) { const o = h.get(c); if (o) { top = Math.max(top, o[0]); low = Math.min(low, o[1]) } } return { top: top / 1000, low: low / 1000 } }
const wideOf = (text: string, serif: boolean, bold: boolean) => { const w = widthsOf(plain(serif), bold)!; return [...text].reduce((n, c) => n + (w.get(c) ?? 550), 0) / 1000 - 0.07 }


/** Hebrew that is given as it stands, from left to right */
const turned = (s: string) => HEBREW.test(s) ? (s.match(/[0-9A-Za-z][0-9A-Za-z.,/:@%-]*[0-9A-Za-z%]|[^]/g) ?? []).reverse().join('') : s
/** Words that were written one by one, and came back as one stretch */
export function apiece(r: Run, inks: Ink[]): Run[] {
  const parts = r.str.trim().split(/\s+/), own = parts.length > 1 ? inks.filter(k => Math.abs(k.y - r.baseline) < 0.6 && (k.x0 + k.x1) / 2 > r.x && (k.x0 + k.x1) / 2 < r.x + r.width).sort((a, b) => a.x0 - b.x0) : []
  if (own.length < 2) return [r]
  // Each is where the same letters were written, in whatever order. Marks and numbers may have come back with another word than their own
  const like = (s: string) => [...s.normalize('NFKC').replace(/[()[\]{}]/g, '(').replace(/\s/g, '')].sort().join(''), left = parts.map(str => ({ str, like: like(str) })), mine = own.map(k => { const n = like(k.text ?? ''), i = left.findIndex(p => p.like === n); return i < 0 ? null : left.splice(i, 1)[0].str })
  if (mine.filter(s => s !== null).length * 2 > own.length) return mine.map((str, i) => ({ ...r, str: str ?? turned(own[i].text!.trim()), x: own[i].x0, width: own[i].x1 - own[i].x0 }))
  if (own.length !== parts.length) return [r]
  // Read from the right or from the left: the way in which each word is as wide as it should be
  const off = (all: string[]) => { const by = all.map((p, i) => Math.log((own[i].x1 - own[i].x0) / Math.max(0.1, wideOf(p, false, false)))), mid = middle(by); return by.reduce((n, b) => n + Math.abs(b - mid), 0) }, back = [...parts].reverse()
  return (off(back) < off(parts) ? back : parts).map((str, i) => ({ ...r, str, x: own[i].x0, width: own[i].x1 - own[i].x0 }))
}

/** The words, where they are now that the page is level. `turn`: how far it was turned, `width` and `height`: of the page. All words of a line were written at one height, that of its middle. */
export function placed(all: Run[], { W, H, k, white }: Sheet, turn: number, width: number, height: number): Word[] {
  const lines: Run[][] = [], moved = (x: number, y: number) => ({ x: width / 2 + (x - width / 2) * Math.cos(turn) - (y - height / 2) * Math.sin(turn), y: height / 2 + (x - width / 2) * Math.sin(turn) + (y - height / 2) * Math.cos(turn) })
  for (const r of [...all].sort((a, b) => a.baseline - b.baseline || a.x - b.x)) {
    const l = lines[lines.length - 1], o = l?.[l.length - 1], size = r.size ?? 10
    if (o && Math.abs(o.baseline - r.baseline) < 0.02 && Math.abs((o.size ?? 10) - size) < 0.02 && r.x - o.x - o.width < size * 6) l.push(r); else lines.push([r])
  }
  return lines.flatMap((l, line) => {
    const from = Math.min(...l.map(r => r.x)), to = Math.max(...l.map(r => r.x + r.width)), y = moved((from + to) / 2, l[0].baseline).y
    return l.map((r): Word => {
      const size = r.size ?? 10, mid = r.x + r.width / 2, x = moved(mid, r.baseline - (mid - (from + to) / 2) * Math.tan(turn)).x - r.width / 2
      return {
        run: { ...r, x, y: r.y + y - r.baseline, baseline: y }, x0: Math.max(0, Math.round(x * k)), x1: Math.min(W, Math.round((x + r.width) * k)), y0: Math.max(0, Math.round((y - size) * k)), y1: Math.min(H, Math.round((y + size * 0.32) * k)),
        ground: white, ink: [0, 0, 0], strength: 0, stroke: 0, flat: 0, steep: 0, top: 0, foot: 0, high: 0, line, letters: r.str.replace(/[^\p{L}\p{N}]/gu, '').length,
      }
    })
  })
}

/** What a word is written on: the colour that most of the dots around its letters have */
function groundOf({ x0: from, x1: to, run: { baseline, size = 10 } }: Word, { left, W, H, k, white }: Sheet): number[] {
  const bins = new Uint32Array(33), y0 = Math.max(0, Math.round((baseline - size * 0.85) * k)), y1 = Math.min(H, Math.round((baseline + size * 0.25) * k)), x0 = Math.max(0, from - 3), x1 = Math.min(W, to + 3), sum = [0, 0, 0]
  const each = (f: (i: number, bin: number) => void) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 4; f(i, (left[i] * 77 + left[i + 1] * 151 + left[i + 2] * 28) >> 11) } }
  each((_, b) => { bins[b]++ })
  // On a photograph a dark ground has many shades, and what is written on it only one
  const about = (b: number) => (bins[b - 2] ?? 0) + (bins[b - 1] ?? 0) + bins[b] + bins[b + 1] + (bins[b + 2] ?? 0) + (bins[b + 3] ?? 0)
  let wide = 31, n = 0
  for (let b = 30; b >= 0; b--) if (about(b) > about(wide)) wide = b
  let best = wide
  for (let b = Math.max(0, wide - 2); b <= Math.min(31, wide + 2); b++) if (bins[b] + bins[b + 1] > bins[best] + bins[best + 1]) best = b
  each((i, b) => { if (b === best || b === best + 1) { n++; for (let c = 0; c < 3; c++) sum[c] += left[i + c] } })
  return n ? sum.map(s => s / n) : white
}

/** Goes over the ink of a word. */
function measure(w: Word, sheet: Sheet) {
  const { data, left, W, k } = sheet, size = w.run.size ?? 10, n = Math.max(1, w.x1 - w.x0), h = Math.max(1, w.y1 - w.y0), away = new Float32Array(n * h), inked: number[] = []
  w.ground = groundOf(w, sheet)
  for (let y = 0; y < h; y++) for (let x = 0; x < n; x++) { const i = ((y + w.y0) * W + x + w.x0) * 4, d = apart([left[i], left[i + 1], left[i + 2]], w.ground); away[y * n + x] = d; if (d > 25) inked.push(d) }
  if (inked.length < 6) return
  const full = inked.sort((a, b) => a - b)[Math.floor(inked.length * 0.85)], half = full / 2, on = (y: number, x: number) => away[y * n + x] > half, sum = [0, 0, 0]
  // How thick a stroke is where it is crossed: its edges are gray, and count for what they are
  const lying: number[] = [], standing: number[] = [], thick = (from: number, len: number, by: number, before: boolean, after: boolean) => { let s = 0; for (let i = before ? -1 : 0; i < len + (after ? 1 : 0); i++) s += Math.min(1, away[from + i * by] / full); return s }
  let area = 0, core = 0
  for (let y = 0; y < h; y++) for (let x = 0, len = 0; x <= n; x++) {
    if (x < n) area += Math.min(1, away[y * n + x] / full)
    if (x < n && on(y, x)) {
      len++
      if (away[y * n + x] > full * 0.9) { core++; for (let c = 0; c < 3; c++) sum[c] += data[((y + w.y0) * W + x + w.x0) * 4 + c] }
    } else if (len) { standing.push(thick(y * n + x - len, len, 1, x > len, x < n)); len = 0 }
  }
  for (let x = 0; x < n; x++) for (let y = 0, len = 0; y <= h; y++) if (y < h && on(y, x)) len++; else if (len) { lying.push(thick((y - len) * n + x, len, n, y > len, y < h)); len = 0 }
  const strokes = (l: number[]) => { const s = l.filter(v => v < size * k * 0.3); return s.length ? middle(s) : 0 }
  w.strength = full
  if (core) w.ink = sum.map(s => s / core)
  // The ink over half of the way around it. Each row and each column that is crossed tells two dots of that
  w.stroke = area / Math.max(1, (lying.length + standing.length) * Math.PI / 4) / k
  w.steep = strokes(standing); w.flat = strokes(lying)
  // Up from its middle and down from it, as far as there is ink. A dot stands apart from its letter
  const row = (y: number) => { for (let x = 0; x < n; x++) if (on(y, x)) return true; return false }, base = Math.round(w.run.baseline * k) - w.y0, gap = Math.round(size * 0.16 * k)
  let top = Math.max(0, Math.min(h - 1, base - Math.round(size * 0.3 * k))), foot = top
  for (let y = top - 1; y >= 0 && y >= top - gap; y--) if (row(y)) top = y
  while (foot + 1 < h && row(foot + 1)) foot++
  w.top = base - top; w.foot = foot + 1 - base
  // The place it was given may be wider than its ink
  const column = (x: number) => { for (let y = top; y <= foot; y++) if (on(y, x)) return true; return false }
  let from = 0, to = n - 1
  while (from < to && !column(from)) from++
  while (to > from && !column(to)) to--
  w.x1 = w.x0 + to + 1; w.x0 += from
  w.run.x = w.x0 / k; w.run.width = (w.x1 - w.x0) / k
}

const byLine = (words: Word[]) => { const rows = new Map<number, Word[]>(); for (const w of words) { const row = rows.get(w.line); if (row) row.push(w); else rows.set(w.line, [w]) } return rows }

/** Two words that were given places which touch: they are parted where there is the most room between letters. */
function part(a: Word, b: Word, { left, W, k }: Sheet) {
  const size = a.run.size ?? 10, least = size * 0.14 * k
  if (b.x0 - a.x1 >= least) return
  const y0 = Math.round((a.run.baseline - size * 0.6) * k), y1 = Math.round((a.run.baseline + size * 0.02) * k), from = Math.max(a.x0 + 2, Math.round(a.x1 - size * k)), to = Math.min(b.x1 - 2, Math.round(b.x0 + size * k))
  const inked = (x: number) => { for (let y = y0; y < y1; y++) { const i = (y * W + x) * 4; if (apart([left[i], left[i + 1], left[i + 2]], a.ground) > a.strength / 2) return true } return false }
  let best = 0, at = 0
  for (let x = from, len = 0; x <= to; x++) if (x < to && !inked(x)) len++; else { if (len > best) { best = len; at = x - len } len = 0 }
  if (best < least) return
  a.x1 = at; b.x0 = at + best
  a.run.width = (a.x1 - a.x0) / k; b.run.x = b.x0 / k; b.run.width = (b.x1 - b.x0) / k
}

/** Measures all words. Those that were read where nothing is are left out. */
export function measured(all: Word[], sheet: Sheet): Word[] {
  for (const w of all) measure(w, sheet)
  // A speck on a line that was wiped is read as a sign, and a word that is given no room is somewhere else
  const speck = (w: Word) => w.letters < 2 && w.top + w.foot < 2 * sheet.k && w.x1 - w.x0 < 2 * sheet.k && !all.some(o => o !== w && o.line === w.line) || w.letters > 1 && w.x1 - w.x0 < w.letters * (w.run.size ?? 10) * 0.06 * sheet.k
  const words = all.filter(w => (w.top || w.foot) && !speck(w)), rows = byLine(words)
  for (const own of rows.values()) { own.sort((a, b) => a.x0 - b.x0); own.forEach((w, i) => { if (i) part(own[i - 1], w, sheet) }) }
  for (const own of rows.values()) {
    // Where the line really is: where the letters that stand on it end
    const base = heavy(own.filter(w => w.letters && reachOf(w.run.str, false).low > -0.03).map(w => [w.foot, w.letters])) ?? 0
    for (const w of own) { w.high = (w.top + base) / sheet.k; w.run.y += base / sheet.k; w.run.baseline += base / sheet.k }
    // The dot that a line of a list begins with is read as some sign or other
    for (const w of own) {
      const others = own.filter(o => o !== w && o.letters > 1), tall = Math.max(0, ...others.map(o => o.top)), high = w.top + w.foot, wide = w.x1 - w.x0, up = (w.top - w.foot) / 2
      if (w.run.str.length < 3 && high < tall * 0.62 && high > tall * 0.15 && wide < high * 1.5 && wide > high * 0.65 && up > tall * 0.25 && up < tall * 0.8 && (others.every(o => o.x0 > w.x1) || others.every(o => o.x1 < w.x0))) { w.run.str = '•'; w.letters = 0 }
    }
  }
  // What stands in one row of a table, or of two columns, stands on one line
  const lines = [...rows.values()].map(own => ({ own, y: own[0].run.baseline, x0: Math.min(...own.map(w => w.run.x)), x1: Math.max(...own.map(w => w.run.x + w.run.width)), n: own.reduce((n, w) => n + w.letters, 0) })).sort((a, b) => a.y - b.y), done = new Set<typeof lines[0]>()
  for (const l of lines) {
    if (done.has(l)) continue
    const off = (l.own[0].run.size ?? 10) * 0.16, row = lines.filter(o => !done.has(o) && o.y >= l.y && o.y - l.y < off && (o === l || o.x0 > l.x1 || o.x1 < l.x0)), y = heavy(row.map(o => [o.y, o.n])) ?? l.y
    for (const o of row) { done.add(o); for (const w of o.own) { w.run.y += y - o.y; w.run.baseline = y } }
  }
  return words
}

/** Which of the typefaces that every computer has a page is the most like, how large each line is, and which words are thicker than the rest. */
export function styleOf(words: Word[]): Style {
  const seen = words.filter(w => w.strength > 30 && w.letters > 1 && w.flat && w.steep), rows = byLine(words), size = new Map<number, number>(), bold = new Set<Word>()
  // In Hebrew the strokes that lie are the thicker ones, and in English those that stand. In a typeface without feet they are nearly alike
  const serif = (heavy(seen.map(w => [HEBREW.test(w.run.str) ? Math.log(w.flat / w.steep) : Math.log(w.steep / w.flat) - 0.15, w.letters])) ?? 0) > 0.08
  const count = (line: number) => rows.get(line)!.reduce((s, w) => s + w.letters, 0), sizeBy = (w: Word) => { const r = reachOf(w.run.str, serif).top; return r > 0.3 && w.high ? w.high / r : w.run.size ?? 10 }
  // Signs are as high as each typeface likes, and letters are not
  for (const [n, own] of rows) { const good = own.filter(w => w.high && w.letters), best = good.filter(w => !/[/()[\]{}|\\@$₪"'״׳]/.test(w.run.str)); size.set(n, heavy((best.length ? best : good).map(w => [sizeBy(w), w.letters])) ?? own[0].run.size ?? 10) }

  const thick = (w: Word) => Math.max(0.05, w.stroke - SOFT) / size.get(w.line)!, usual = heavy(seen.map(w => [thick(w), w.letters])) ?? 0.08
  for (const own of rows.values()) {
    const all = own.filter(w => seen.includes(w)), more = all.map(w => thick(w) / usual), sum = all.reduce((n, w) => n + w.letters, 0)
    // A whole line tells it better than a word does
    if (all.length && all.reduce((n, w, i) => n + more[i] * w.letters, 0) / sum > (sum > 8 ? 1.16 : 1.22) && Math.min(...more) > 1.02 && all.reduce((n, w, i) => n + (more[i] > 1.1 ? w.letters : 0), 0) > sum * 0.7) { own.forEach(w => bold.add(w)); continue }
    all.forEach((w, i) => { if (more[i] > (w.letters > 3 ? 1.22 : 1.3)) bold.add(w) })
    all.forEach((w, i) => { if (!bold.has(w) && more[i] > 1.12 && (bold.has(all[i - 1]) || bold.has(all[i + 1]))) bold.add(w) })
  }

  // How wide it is written, next to the typeface it is taken for: what a line's width tells of its size is finer than what its height does
  const wider = [false, true].map(he => { const own = words.filter(w => w.letters > 2 && HEBREW.test(w.run.str) === he); return own.length > 3 ? Math.min(1.35, Math.max(0.7, heavy(own.map(w => [w.run.width / wideOf(w.run.str, serif, bold.has(w)) / size.get(w.line)!, w.letters]))!)) : 0 }), wide = (hebrew: boolean) => wider[+hebrew]
  const torn = new Map<number, number>()
  for (const [n, own] of rows) {
    const good = own.filter(w => w.letters > 1), a = good.reduce((s, w) => s + w.run.width, 0), b = good.reduce((s, w) => s + wideOf(w.run.str, serif, bold.has(w)) * (wide(HEBREW.test(w.run.str)) || wide(true) || 1), 0)
    if (count(n) < 6) continue
    if (Math.abs(a / b / size.get(n)! - 1) < 0.1) size.set(n, a / b); else torn.set(n, a / b)
  }
  // A number alone does not tell its size well: its signs are as high as each typeface likes. It has that of the words around it
  const near = (n: number) => rows.get(n)![0].run.baseline, long = (n: number) => rows.get(n)!.reduce((s, w) => s + w.letters, 0), spoken = [...rows].filter(([, own]) => own.reduce((s, w) => s + (/\p{L}{2}/u.test(w.run.str) ? w.letters : 0), 0) > 5).map(([n]) => n)
  for (const [n, own] of rows) if (own.every(w => !/\p{L}{2}/u.test(w.run.str))) {
    const s = size.get(n)!, beside = spoken.filter(o => Math.abs(size.get(o)! / s - 1) < 0.27 && Math.abs(near(o) - near(n)) < s * 5).sort((a, b) => Math.abs(near(a) - near(n)) - Math.abs(near(b) - near(n)) || long(b) - long(a))[0]
    if (beside !== undefined) { size.set(n, size.get(beside)!); torn.delete(n) }
  }
  // Lines of one paragraph have one size
  const places = [...rows].map(([n, own]) => ({ n, y: own[0].run.baseline, x0: Math.min(...own.map(w => w.run.x)), x1: Math.max(...own.map(w => w.run.x + w.run.width)), bold: own.filter(w => bold.has(w)).length * 2 > own.length })).sort((a, b) => a.y - b.y), group = new Map<number, number[]>()
  places.forEach((p, i) => {
    const s = size.get(p.n)!, o = places.slice(0, i).findLast(o => p.y - o.y > s * 0.9 && p.y - o.y < s * 2.1 && Math.min(o.x1, p.x1) - Math.max(o.x0, p.x0) > Math.min(o.x1 - o.x0, p.x1 - p.x0) * 0.6), t = o && size.get(o.n)!
    if (o && t && !torn.has(p.n) && !torn.has(o.n) && o.bold === p.bold && Math.abs(s / t - 1) < 0.085) { const g = group.get(o.n)!; g.push(p.n); group.set(p.n, g) } else group.set(p.n, [p.n])
  })
  for (const g of new Set(group.values())) if (g.length > 1) { const s = heavy(g.map(n => [size.get(n)!, count(n)])); if (s) g.forEach(n => size.set(n, s)) }
  // Sizes that are nearly the same are the same. A line of a few letters does not tell its own well, and is taken for one that others have
  const steps: Array<{ all: Array<[number, number]>; size: number; n: number }> = [], total = words.reduce((n, w) => n + w.letters, 0)
  for (const [n, s] of [...size].filter(([n]) => count(n) > 5 && !torn.has(n)).sort((a, b) => a[1] - b[1])) { const l = steps[steps.length - 1]; if (l && s < l.size * 1.045) { l.all.push([s, count(n)]); l.n += count(n); l.size = heavy(l.all) ?? l.size } else steps.push({ all: [[s, count(n)]], size: s, n: count(n) }) }
  const strong = steps.filter(s => s.n > total * 0.05 || s.n > 60)
  // Where its height and its width do not tell the same, it is the one that others have too
  for (const [n, s] of torn) { const known = [s, size.get(n)!].flatMap(v => strong.filter(o => Math.abs(o.size / v - 1) < (count(n) > 11 ? 0.06 : 0.1)).slice(0, 1)); if (known.length) size.set(n, known[0].size) }
  const sizeOf = (line: number) => {
    const s = size.get(line)!, off = (l: { size: number }) => Math.abs(l.size / s - 1), n = count(line), near = n > 11 ? 0.03 : n > 5 ? 0.06 : 0.13, one = (n > 5 ? steps : strong).filter(l => off(l) < near).reduce<typeof steps[0] | null>((a, b) => !a || (n > 5 ? b.n > a.n : off(b) < off(a)) ? b : a, null)
    return Math.max(4, Math.round((one ? one.size : s) * 2) / 2)
  }
  return { serif, bold, size, sizeOf, wide }
}

/** The colours that a page is written in: those that are nearly the same are one. */
export function coloursOf(words: Word[]): Map<Word, string> {
  const all: Array<{ sum: number[]; n: number }> = [], own = words.map(w => {
    const strong = (c: number[]) => Math.max(...c) - Math.min(...c), one = all.find(o => { const c = o.sum.map(v => v / o.n); return apart(c, w.ink) < 34 && Math.abs(strong(c) - strong(w.ink)) < 20 }) ?? all[all.push({ sum: [0, 0, 0], n: 0 }) - 1], n = Math.max(1, w.letters)
    for (let i = 0; i < 3; i++) one.sum[i] += w.ink[i] * n
    one.n += n
    return one
  })
  return new Map(words.map((w, i) => [w, inkOf(own[i].sum.map(v => v / own[i].n))]))
}
export const hexOf = (c: number[]) => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
/** The colour that something was printed in. What is nearly black was black, and what is nearly white was white. A photograph that was cleaned has its dark colours darker than they were. */
export function inkOf(c: number[]): string {
  const most = Math.max(...c), least = Math.min(...c)
  if (most < 105 && (most - least < 22 || most - least < most * 0.4)) return '#000000'
  return least > 214 ? '#ffffff' : hexOf(most < 75 ? c.map(v => v * 75 / most) : c)
}
