/** What one of the two models read, in the order it read it. `flags`: 1 begins a line, 2 ends it. Places are in dots. */
export interface Raw { text: string; rect: { left: number; top: number; right: number; bottom: number }; confidence: number; flags: number }
/** A place on the page. In dots, or in parts of the page. */
export interface Box { x0: number; y0: number; x1: number; y1: number }
/** One word as it is read, and where it is */
export interface Word extends Box { text: string; sure: number }
/** Words as they follow each other when they are read. `rtl` when the line is Hebrew. */
export interface Line { rtl: boolean; words: Word[] }

const HEBREW = /[א-ת]/g, OTHER = /[A-Za-z0-9]/g
const count = (s: string, what: RegExp) => s.match(what)?.length ?? 0
/** Marks that no print of today has, and that the model sees in specks */
const plain = (s: string) => s.replace(/[\u0591-\u05c7\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()

type Seen = Word & { line: number; score: number }
const seen = (all: Raw[], hebrew: boolean): Seen[] => {
  let line = -1
  return all.flatMap(r => {
    if (r.flags & 1 || line < 0) line++
    const text = plain(r.text), n = text.length, sure = r.confidence, he = count(text, HEBREW), other = count(text, OTHER)
    if (!n || (!hebrew && !other) || /^[|_]+$/.test(text)) return []
    // Letters are not so narrow. It is the edge of something
    if (n > 1 && r.rect.bottom - r.rect.top > 4 * (r.rect.right - r.rect.left) / n) return []
    // The Hebrew model is good at Hebrew and drops digits. The other one makes something of every Hebrew word, but is not sure of it.
    const score = hebrew ? sure * (he ? 1 : .75) + (he > 1 ? .08 : text.includes('₪') ? .3 : 0) : sure * (.6 + .4 * other / n) - (n < 3 && !/^\d+$/.test(text) ? .06 : 0)
    return [{ text, x0: r.rect.left, y0: r.rect.top, x1: r.rect.right, y1: r.rect.bottom, sure, line, score }]
  })
}
const along = (a: Word, b: Word) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), across = (a: Word, b: Word) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
const same = (a: Word, b: Word) => along(a, b) > .25 * Math.min(a.x1 - a.x0, b.x1 - b.x0) && across(a, b) > .4 * Math.min(a.y1 - a.y0, b.y1 - b.y0)

/** The word itself, or without the small words that Hebrew writes in front of it */
const has = (v: string, known: (word: string) => boolean) => { for (let k = 0; k < Math.min(4, v.length - 1); k++) if ((!k || /^[והבכלמש]+$/.test(v.slice(0, k))) && known(v.slice(k))) return true; return false }
const LAST = /([א-ת]+)ס(?![א-ת])/g
/**
 * In many typefaces the last ם is read as ס. Where the dictionary has only the one, it
 * is that. A page where that happened again and again is in such a typeface: there it is
 * so also where both are words.
 */
export function mender(all: string[], known: (word: string) => boolean): (text: string) => string {
  const sure = (w: string) => !has(`${w}ס`, known) && has(`${w}ם`, known), such = all.reduce((n, t) => n + [...t.matchAll(LAST)].filter(m => sure(m[1])).length, 0) > 2
  return text => text.replace(LAST, (old, w: string) => sure(w) || (such && has(`${w}ם`, known)) ? `${w}ם` : old)
}

/** Hebrew letters among digits and marks, but not as in "ב-2024" or "סה״כ" */
const isOdd = ({ text, sure }: Word) => {
  const he = count(text, HEBREW)
  if (/^([והבכלמש]{1,3}-?)?[\d.,/:%()-]+$/.test(text)) return sure < .8 || (!he && text.length < 3)
  return he ? !/^["'(\[]*[א-ת]+(["'\-/.״׳][א-ת]+)*["')\].,:;!?]*$/.test(text) && (/\d|[|\\!₪]/.test(text) || sure < .5) : count(text, /[A-Za-z]/g) > 0 && (sure < .8 || /[!|\\]/.test(text))
}

/** Words that stand one beside the other: each goes on from the one before it, so a line may climb. */
function rows(words: Seen[]): Seen[][] {
  const out: Seen[][] = []
  for (const w of words.sort((a, b) => a.x0 - b.x0)) {
    const row = out.find(r => { const o = r[r.length - 1]; return across(o, w) > .3 * Math.min(o.y1 - o.y0, w.y1 - w.y0) && along(o, w) < .5 * Math.min(o.x1 - o.x0, w.x1 - w.x0) })
    if (row) row.push(w); else out.push([w])
  }
  return out.sort((a, b) => a[0].y0 - b[0].y0)
}

/**
 * Two readings of a page as one: each word from the model that is the surer of it.
 * The lines are those that the Hebrew model saw, as it goes from right to left when
 * there are columns.
 */
export async function together(hebrew: Raw[], latin: Raw[], known: (word: string) => boolean, near: (boxes: Box[]) => Promise<Array<{ text: string; sure: number }>>): Promise<Line[]> {
  const h = seen(hebrew, true), l = seen(latin, false), taken: Seen[] = []
  for (const w of [...h, ...l].sort((a, b) => b.score - a.score)) if (!taken.some(t => same(t, w))) taken.push(w)
  // What the Hebrew model made of an address or a number is easily told from words. The other one reads it again from near.
  const odd = taken.filter(w => isOdd(w)), again = await near(odd.map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })))
  odd.forEach((w, i) => { const { text, sure } = again[i], t = plain(text); if (sure > .5 && count(t, OTHER) > t.length * .6) { w.text = t; w.sure = sure } })
  const mine = new Set(h), lines = new Map<number, Seen[]>(), put = (n: number, w: Seen) => { const at = lines.get(n); if (at) at.push(w); else lines.set(n, [w]) }
  const last = h.reduce((m, w) => Math.max(m, w.line), 0)
  for (const w of taken) {
    if (mine.has(w)) { put(w.line, w); continue }
    // The same ink was seen by the Hebrew model as well, as something else, or there is something of its line beside it
    let best: Seen | null = null, most = 0, front = ''
    for (const o of h) {
      const high = across(o, w) / Math.min(o.y1 - o.y0, w.y1 - w.y0), gap = -along(o, w)
      if (high < .5) continue
      if (gap < 0) front ||= o.text.match(/^[והבכלמש]{1,3}-/)?.[0] ?? ''
      const near = gap < 0 ? 2 - gap / (w.x1 - w.x0) : 1 / (1 + gap / (w.y1 - w.y0))
      if (near > most && near > .2) { most = near; best = o }
    }
    // "ב-Zoom" is one word of both: the letter before the hyphen is made something else by the model that knows no Hebrew
    const both = front && w.text.match(/^([.,;:)]*)([A-Za-z].*)-.{1,2}$/)
    if (both) w.text = front + both[2] + both[1]
    put(best ? best.line : last + 1 + w.line, w)
  }
  // A column of numbers is no line, though the model may take it for one
  for (const [n, words] of [...lines]) for (const [i, row] of rows(words).entries()) lines.set(n + i / 1000, row)
  const middle = (s: { y0: number; y1: number }[]) => s.reduce((n, w) => n + w.y0 + w.y1, 0) / s.length
  const order = [...lines].map(([n, words]) => ({ n, words, y: middle(words) })).sort((a, b) => a.n - b.n), known_ = order.filter(o => o.n <= last)
  // Lines that only the other model saw go in where they are on the page
  for (const o of order) if (o.n > last) { const at = known_.findIndex(k => k.y > o.y); known_.splice(at < 0 ? known_.length : at, 0, o) }
  const mended = mender(taken.map(w => w.text), known), page = taken.reduce((s, w) => s + count(w.text, HEBREW) - count(w.text, /[A-Za-z]/g), 0) >= 0
  // Of two lines one above the other the upper is first, whatever the order they were seen in
  const box = (s: Seen[]) => ({ x0: Math.min(...s.map(w => w.x0)), x1: Math.max(...s.map(w => w.x1)), high: Math.max(...s.map(w => w.y1 - w.y0)) })
  for (let i = 1; i < known_.length; i++) for (let k = i; k > 0; k--) {
    const a = known_[k - 1], b = known_[k], p = box(a.words), q = box(b.words)
    if (a.y - b.y < .5 * Math.min(p.high, q.high) || Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) < .3 * Math.min(p.x1 - p.x0, q.x1 - q.x0)) break
    known_[k - 1] = b; known_[k] = a
  }
  return known_.map(({ words }) => {
    const he = words.reduce((n, w) => n + count(w.text, HEBREW), 0), la = words.reduce((n, w) => n + count(w.text, /[A-Za-z]/g), 0), rtl = he + la === 0 ? page : he * 2 >= la
    const row: Word[] = words.sort((a, b) => a.x0 - b.x0).map(({ text, x0, y0, x1, y1, sure }) => ({ text: mended(text), x0, y0, x1, y1, sure }))
    return { rtl, words: rtl ? asRead(row).map(w => ({ ...w, text: turnedMarks(w.text) })) : row }
  }).filter(l => l.words.length)
}

/** Words of a Hebrew line, given as they stand from left to right, as they are read: from the right, but what is in Latin letters from the left. */
function asRead(row: Word[]): Word[] {
  const out: Word[] = [], latin = (w: Word) => !count(w.text, HEBREW) && /[A-Za-z]/.test(w.text), number = (w: Word) => !count(w.text, HEBREW) && /\d/.test(w.text)
  for (let i = row.length - 1; i >= 0; i--) {
    // "HDMI 2.0" is one piece: a number belongs to the Latin word before it. Not over the gap between two columns
    const near = (n: number) => n > 0 && row[n].x0 - row[n - 1].x1 < 1.2 * (row[n].y1 - row[n].y0)
    let k = i
    if (number(row[k]) && !latin(row[k]) && near(k) && latin(row[k - 1])) k--
    if (latin(row[k])) while (near(k) && latin(row[k - 1])) k--
    for (let j = k; j <= i; j++) out.push(row[j])
    i = k
  }
  return out
}
/** A comma after a number stands on its left in a Hebrew line, and the model that reads from left to right puts it first */
const turnedMarks = (t: string) => /^[.,;:]+[A-Za-z0-9]/.test(t) && !count(t, HEBREW) ? t.replace(/^([.,;:]+)(.*)$/, '$2$1') : t

export const textOf = (lines: Line[]) => lines.map(l => l.words.map(w => w.text).join(' ')).join('\n')
