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
const along = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), across = (a: Box, b: Box) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
const same = (a: Word, b: Word) => along(a, b) > .25 * Math.min(a.x1 - a.x0, b.x1 - b.x0) && across(a, b) > .4 * Math.min(a.y1 - a.y0, b.y1 - b.y0)

/** The word itself, or without the small words that Hebrew writes in front of it */
const has = (v: string, known: (word: string) => boolean) => { for (let k = 0; k < Math.min(4, v.length - 1); k++) if ((!k || /^[והבכלמש]+$/.test(v.slice(0, k))) && known(v.slice(k))) return true; return false }
const LAST = /([א-ת]+)ס(?![א-ת'׳])/g
/**
 * In many typefaces the last ם is read as ס. Where the dictionary has only the one, it
 * is that. A page where that happened again and again is in such a typeface: there it is
 * so also where both are words.
 */
export function mender(all: string[], known: (word: string) => boolean): (text: string) => string {
  const sure = (w: string) => !has(`${w}ס`, known) && has(`${w}ם`, known), such = all.reduce((n, t) => n + [...t.matchAll(LAST)].filter(m => sure(m[1])).length, 0) > 2
  // The last ץ is read as a stroke that leans
  const leans = (t: string) => inner(t.replace(/([א-ת]{2,})\\/g, (old, w: string) => has(`${w}ץ`, known) ? `${w}ץ` : old), known)
  // A letter that only ends words has nothing after it
  const ends = (t: string) => t.replace(/^([א-ת]+[ךםןףץ])[א-ת+*|]$/, (old, w: string) => has(w, known) ? w : old)
  const lasts = (t: string) => leans(ends(t)).replace(LAST, (old, w: string) => sure(w) || (such && has(`${w}ם`, known)) ? `${w}ם` : old).replace(/([א-ת]{1,})צ(?![א-ת'׳])/g, (old, w: string) => !has(old, known) && has(`${w}ץ`, known) ? `${w}ץ` : old)
  // Other letters are mistaken in one typeface and not in the next. One such word may be a name; when there are some, it is the typeface
  const words = new Set(all.flatMap(t => lasts(t).match(/[א-ת]{3,}/g) ?? []).filter(w => !has(w, known))), found = new Map<string, number>()
  for (const w of words) for (const [to, from] of Object.entries(MISTAKEN)) { const f = from.find(f => better(w, f, to, known)); if (f) found.set(to, (found.get(to) ?? 0) + (f.length > 1 ? 1.5 : 1)) }
  const often = [...found].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).map(([to]) => to)
  return text => lasts(text).replace(/[א-ת]{3,}/g, w => { if (often.length && !has(w, known)) for (const to of often) for (const from of MISTAKEN[to]) { const b = better(w, from, to, known); if (b) return b } return w })
}
/** A long ו is read as a last ן, where no last letter can be. Two words that were read as one stay */
const inner = (t: string, known: (word: string) => boolean) => t.replace(/[א-ת]*ן[א-ת]+/g, w => { const o = w.replace(/ן(?=[א-ת])/g, 'ו'), at = w.indexOf('ן') + 1; return has(o, known) && !(has(w.slice(0, at), known) && has(w.slice(at), known)) ? o : w })
/** What is read in place of a letter, in one typeface or another */
const MISTAKEN: Record<string, string[]> = { 'ש': ['עו', 'שו', 'שש', 'ע'], 'כ': ['ב'], 'ע': ['ט', 'נ', 'צ'], 'ר': ['ו'], 'ת': ['ח'], 'ס': ['פ'], 'ז': ['ט'], 'ג': ['נ'] }
/** The word with the letter that belongs there, if that makes a word of it */
function better(w: string, from: string, to: string, known: (word: string) => boolean): string | null {
  for (let i = w.indexOf(from); i >= 0; i = w.indexOf(from, i + 1)) { const t = w.slice(0, i) + to + w.slice(i + from.length); if (has(t, known)) return t }
  const all = w.split(from).join(to)
  return all !== w && has(all, known) ? all : null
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

/** Two words that were read as one, and nothing else they could be: a last letter in the middle, or a word there is none of made of two that there are. Where the second one begins. */
export function joint(text: string, known: (word: string) => boolean): number {
  if (!/^[א-ת]{5,}[.,:;!?]?$/.test(text)) return 0
  const only = text.replace(/[.,:;!?]$/, ''), last = /[םןץףך](?=[א-ת]{2})/.exec(only)
  if (last && last.index > 0) return last.index + 1
  if (has(only, known) || has(only.replace(/ס$/, 'ם').replace(/צ$/, 'ץ'), known)) return 0
  const at = [...only].map((_, i) => i).filter(i => i > 3 && only.length - i > 3 && known(only.slice(0, i)) && has(only.slice(i), known))
  return at.length === 1 ? at[0] : 0
}

/** Single places, read from near. `by`: made that much smaller first */
type Near = (boxes: Box[], by?: number) => Promise<Array<{ text: string; sure: number }>>
export interface More {
  /** Places with ink that nobody read. Those that could be read now have a text */
  missed: (words: Box[]) => Promise<Word[]>
  /** What the Hebrew model makes of single places */
  hebrew: Near
}
/**
 * A word that the dictionary does not have is a name, or was not read well. It is read
 * again at other sizes. A name comes back as it was. What was not read well comes back
 * as a word, and as the same one.
 */
async function readAgain(taken: Word[], known: (word: string) => boolean, more: More) {
  const parts = (t: string) => /^([^א-ת\d]*)([א-ת]+)([^א-ת\d]*)$/.exec(t), last = (t: string) => t.replace(/ס$/, 'ם').replace(/צ$/, 'ץ')
  const odd = taken.filter(w => { const p = parts(w.text); return p && p[2].length > 2 && !has(last(p[2]), known) && !has(p[2], known) }).slice(0, 80)
  if (!odd.length) return
  const certain = new Map<Word, string>(), read = async (words: Word[], by: number) => (await more.hebrew(words.map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })), by)).map((r, i) => {
    const t = parts(plain(r.text).trim())?.[2] ?? '', w = t && !has(t, known) && has(last(t), known) ? last(t) : t
    if (r.sure > .85 && words[i].sure < .5 && w.length > 3 && has(w, known) && !certain.has(words[i])) certain.set(words[i], w)
    return w
  })
  /** Whether it is what a letter that is often mistaken makes of the word */
  const slip = (from: string, to: string) => Object.entries(MISTAKEN).some(([right, all]) => all.some(wrong => [...from].some((_, i) => from.startsWith(wrong, i) && from.slice(0, i) + right + from.slice(i + wrong.length) === to)))
  const first = await read(odd, .85), second = await read(odd, .7), apart = odd.filter((_, i) => first[i] !== second[i] && [first[i], second[i]].some(t => t.length > 3 && has(t, known))), third = apart.length ? await read(apart, .99) : []
  /** Whether all letters of the one are in the other, in their order */
  const within = (a: string, b: string) => { let i = 0; for (const c of b) if (c === a[i]) i++; return i === a.length }
  odd.forEach((w, i) => {
    const own = parts(w.text)!, k = apart.indexOf(w), t = first[i] === second[i] ? first[i] : k >= 0 && (third[k] === first[i] || third[k] === second[i]) ? third[k] : [first[i], second[i], k >= 0 ? third[k] : ''].find(t => t.length > 3 && has(t, known) && slip(own[2], t)) ?? certain.get(w) ?? ''
    if (t.length < 2 || !has(t, known) || (t.length < 4 ? !within(t, own[2]) && !within(own[2], t) : Math.abs(t.length - own[2].length) > 2)) return
    w.text = own[1] + t + own[3]
  })
}
/** A number that the model is not sure of, in the same way: what it is at two other sizes, when that is one number. */
async function countAgain(taken: Word[], near: Near) {
  const odd = taken.filter(w => w.sure < .6 && w.text.length > 1 && /\d/.test(w.text) && !/[א-תA-Za-z]/.test(w.text)).slice(0, 60)
  if (!odd.length) return
  const boxes = odd.map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })), first = await near(boxes, .85), second = await near(boxes, .7)
  odd.forEach((w, i) => { const t = first[i].text.trim(); if (t === second[i].text.trim() && /^[(₪$€]?\d[\d.,:/-]*\d[)₪€%]?[.,:]?$/.test(t) && Math.min(first[i].sure, second[i].sure) > w.sure) { w.text = t; w.sure = first[i].sure } })
}
/** The numbers of a list, or of the rows of a table: 1, 2, one that was not read well, 4. What it is is told by the others. `left`: ink that nobody could read. */
function counted(taken: Seen[], left: Word[], high: number, hebrew: boolean) {
  const value = (w: Word) => { const m = /^[.)]?(\d{1,3})[.)]?$/.exec(w.text); return m ? +m[1] : NaN }, keys = [(w: Box) => w.x1, (w: Box) => w.x0, (w: Box) => (w.x0 + w.x1) / 2], done = new Set<Word>()
  for (const key of keys) for (const first of taken.filter(w => value(w) >= 1).sort((a, b) => a.y0 - b.y0)) {
    if (done.has(first)) continue
    const at = (w: Word) => Math.abs(key(w) - key(first)) < high * .4 + Math.abs(w.y0 - first.y0) * .008, numbers = taken.filter(w => value(w) >= 0 && at(w)), widest = Math.max(...numbers.map(w => w.x1 - w.x0))
    const all: Word[] = [...taken, ...left].filter(w => !done.has(w) && at(w) && w.x1 - w.x0 <= widest * 1.6 + high * .3).sort((a, b) => a.y0 - b.y0), by = new Map<number, number>()
    all.forEach((w, i) => { const v = value(w); if (v >= 0) by.set(v - i, (by.get(v - i) ?? 0) + 1) })
    const [from, n] = [...by].sort((a, b) => b[1] - a[1])[0] ?? [0, 0], fits = all.map((w, i) => value(w) === i + from)
    if (n < 2 || n < all.length * .5) continue
    const own = all.filter((_, i) => fits[i]), dotted = own.filter(w => /\D/.test(w.text)), text = (w: Word) => taken.some(o => o !== w && count(o.text, /\p{L}/gu) > 1 && across(o, w) > .4 * Math.min(o.y1 - o.y0, w.y1 - w.y0) && along(o, w) <= 2 && along(o, w) > -1.6 * high)
    // Some points are too faint to be seen, but only a list has any
    const end = dotted.length * 2 > own.length || dotted.length && own.filter(text).length > own.length * .7 ? dotted[0].text.replace(/\d/g, '')[0] : ''
    const wide = (w: Word) => w.x1 - w.x0, one = Math.max(0, ...own.filter(w => value(w) < 10).map(wide))
    // What is written over them is mostly the same
    const top = all[1 - from] ?? own[0], tall = top.y1 - top.y0, over = n > 2 && from < 2 && hebrew && !end ? taken.filter(w => w.y1 < top.y0 + 2 && w.y0 > top.y0 - tall * 4 && wide(w) < high * 3 && Math.min(Math.abs(w.x0 - top.x0), Math.abs(w.x1 - top.x1), Math.abs(w.x0 + w.x1 - top.x0 - top.x1) / 2) < high * 1.2) : []
    const head = over.length && { x0: Math.min(...over.map(w => w.x0)), x1: Math.max(...over.map(w => w.x1)), y0: Math.min(...over.map(w => w.y0)), y1: Math.max(...over.map(w => w.y1)) }
    if (head && wide(head as Word) < high * 3 && head.y1 - head.y0 < tall * 1.7 && keys.some(k => Math.abs(k(head) - k(top)) < high * .5) && over.every(w => /^מ[א-ת][^א-ת]?$|^מסי$/.test(w.text) || w.text.length < 4 && w.sure < .9 && !/^\d{2,}$|^[א-ת]{3}$/.test(w.text))) {
      Object.assign(over[0], head, { text: "מס'" }); done.add(over[0])
      for (const w of over.slice(1)) taken.splice(taken.indexOf(w), 1)
    }
    all.forEach((w, i) => {
      const n1 = i + from, v = value(w), between = fits[i - 1] && fits[i + 1]
      if (fits[i]) { if (end && !/\D/.test(w.text)) w.text += end; done.add(w); return }
      if (n1 < 1 || /\d\.\d/.test(w.text)) return
      // Another number stays what it is, unless the ones on both sides of it say that it cannot be. So does a word
      if (v >= 0 ? !(between && n > 2) && !(n > 3 && v < 10 && n1 > 9 && one && wide(w) > one * 1.4) : !between && (n < 3 || /[א-ת]{2}|[A-Za-z]{3}/.test(w.text) && w.sure > .5)) return
      Object.assign(w, { text: n1 + end, sure: .8 }); done.add(w)
      const k = left.indexOf(w)
      if (k >= 0) { left.splice(k, 1); taken.push({ ...w, line: 0, score: .8 }) }
    })
  }
}
/** The numbers that a list begins with. A digit alone at the beginning of a line is often read as anything, but the ones over and under it tell what it is. */
function listed(taken: Seen[], left: Word[], high: number) {
  interface Mark extends Box { of: Word; point?: Word; value: number; dotted: boolean }
  const marks: Mark[] = [], beside = (a: Box, b: Box) => across(a, b) > .4 * Math.min(a.y1 - a.y0, b.y1 - b.y0)
  for (const w of [...taken, ...left]) {
    if (w.text.length > 3 || /\p{L}{3}|[*•"']|\d.\d/u.test(w.text) || w.y1 - w.y0 < high * .6) continue
    const row = taken.filter(o => o !== w && beside(o, w)), words = row.filter(o => count(o.text, /\p{L}/gu) > 1), after = words.some(o => o.x0 >= w.x1 && o.x0 - w.x1 < high * 1.6), before = words.some(o => o.x1 <= w.x0 && w.x0 - o.x1 < high * 1.6)
    if (after === before) continue
    // Its point was read by itself, as a point or as a dash
    const point = taken.find(o => o !== w && /^[.,\-)]$/.test(o.text) && o.x1 - o.x0 < high * .4 && Math.abs(o.y1 - w.y1) < high * .4 && along(o, w) > -high * .4 && along(o, w) < 3)
    if (row.some(o => o !== point && (after ? o.x1 <= w.x0 + 2 && w.x0 - o.x1 < high * 8 : o.x0 >= w.x1 - 2 && o.x0 - w.x1 < high * 8))) continue
    // A short word is a word, when nothing says that it is a number
    if (/\p{L}{2}/u.test(w.text) && (!point || w.sure > .9)) continue
    const m = /^[.)]?(\d{1,2})[.)]?$/.exec(w.text)
    marks.push({ x0: Math.min(w.x0, point?.x0 ?? w.x0), x1: Math.max(w.x1, point?.x1 ?? w.x1), y0: w.y0, y1: Math.max(w.y1, point?.y1 ?? 0), of: w, point, value: m ? +m[1] : NaN, dotted: !!point || /[.)]/.test(w.text) })
  }
  marks.sort((a, b) => a.y0 - b.y0)
  const done = new Set<Mark>()
  for (const first of marks) {
    if (done.has(first) || !first.dotted || !(first.value > 0)) continue
    const own = marks.filter(m => !done.has(m) && Math.min(Math.abs(m.x0 - first.x0), Math.abs(m.x1 - first.x1)) < high * .35), by = new Map<number, number>()
    own.forEach((m, i) => { if (m.dotted && m.value > 0) by.set(m.value - i, (by.get(m.value - i) ?? 0) + 1) })
    const [from, n] = [...by].sort((a, b) => b[1] - a[1])[0], fits = own.map((m, i) => m.value === i + from), last = fits.lastIndexOf(true), start = Math.max(0, 1 - from), of = own.slice(start, last + 1)
    // One alone tells of the others only when there are as many over it as it says, each with its point
    if (from > 1 || of.some((m, i) => !fits[start + i] && m.dotted && m.value > 0 && m.of.sure > .9) || (n < 2 ? of.length < 3 || !of.every(m => m.dotted) : of.length > n * 3)) continue
    const end = /\)/.test(of.map(m => m.of.text).join('')) ? ')' : '.'
    of.forEach((m, i) => {
      done.add(m)
      const k = left.indexOf(m.of), at = { x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1 }, text = `${start + i + from}${end}`
      if (m.point) taken.splice(taken.indexOf(m.point as Seen), 1)
      if (k >= 0) { left.splice(k, 1); taken.push({ ...at, text, sure: .8, line: 0, score: .8 }) } else Object.assign(m.of, at, { text, sure: Math.max(.8, m.of.sure) })
    })
  }
}

async function addMissed(taken: Seen[], known: (word: string) => boolean, near: Near, more: More) {
  const box = ({ x0, y0, x1, y1 }: Box) => ({ x0, y0, x1, y1 }), high = [...taken].map(w => w.y1 - w.y0).sort((a, b) => a - b)[taken.length >> 1], left: Word[] = []
  // A digit or two alone in a cell were read as anything. They are read again, by themselves
  const alone = new Set(taken.filter(w => w.text.length < 3 && (w.text === '₪' || w.sure < (/^\d+$/.test(w.text) ? .9 : .85)) && !taken.some(o => o !== w && !/^[.,)]$/.test(o.text) && across(o, w) > .4 * Math.min(o.y1 - o.y0, w.y1 - w.y0) && along(o, w) > -high)))
  const found: Word[] = []
  for (const p of await more.missed(taken.filter(w => !alone.has(w)).map(box))) {
    const again = [...alone].find(w => same(w, p))
    if (again) { if (p.text && (p.sure > again.sure || !/\d/.test(again.text))) Object.assign(again, box(p), { text: p.text, sure: p.sure }); continue }
    // Around a word that was read: the longer of the two
    const within = taken.find(w => along(w, p) > .8 * (w.x1 - w.x0) && across(w, p) > .5 * (w.y1 - w.y0))
    if (within) { if (p.text.length > within.text.length && /\d/.test(within.text)) Object.assign(within, box(p), { text: p.text, sure: p.sure }); else if (/^\d$/.test(within.text) && !p.text && p.x1 - p.x0 > (within.x1 - within.x0) * 1.5) Object.assign(within, box(p), { sure: .3 }); continue }
    // A word that was read and was given a place as flat as a line: this is where it is
    const flat = taken.find(w => w.y1 - w.y0 < high * .4 && count(w.text, /[\p{L}\p{N}]/gu) > 1 && along(w, p) > .7 * Math.max(w.x1 - w.x0, p.x1 - p.x0) && across(w, p) > -high * .8)
    if (flat) Object.assign(flat, box(p)); else if (p.text) { const w = { ...p, line: 0, score: p.sure }; taken.push(w); found.push(w) } else left.push(p)
  }
  // The end of a number or of an address that was read, or its beginning: together they are read again
  const joins: Array<{ of: Word[]; box: Box }> = [], used = new Set<Word>(), pieces = [...taken.filter(w => count(w.text, OTHER) && !count(w.text, HEBREW)), ...left]
  for (const p of [...left, ...found.filter(w => /^[\d.,]+$/.test(w.text))]) {
    if (used.has(p)) continue
    const of: Word[] = [p], b = box(p)
    for (let more = true; more;) {
      more = false
      for (const w of pieces) if (!of.includes(w) && !used.has(w) && across(b, w) > Math.min(b.y1 - b.y0, w.y1 - w.y0) * .5 && along(b, w) <= 2 && along(b, w) > -high * .4) { of.push(w); more = true; Object.assign(b, { x0: Math.min(b.x0, w.x0), x1: Math.max(b.x1, w.x1), y0: Math.min(b.y0, w.y0), y1: Math.max(b.y1, w.y1) }) }
    }
    if (of.length > 1 && of.some(w => w.text)) { of.forEach(w => used.add(w)); joins.push({ of, box: b }) }
  }
  // At one size it is not read, and at another it is
  for (const by of [undefined, .85, .7]) for (const [i, { text, sure }] of (joins.length ? await near(joins.map(j => j.box), by) : []).entries()) {
    const { of, box: b } = joins[i], t = plain(text), read = of.filter(w => w.text)
    if (!of.length || sure < .5 || !/^[\d.,:/%₪$€()-]+$/.test(t) && !(!by && /^[!-~]+$/.test(t) && count(t, OTHER) > t.length * .7) || t.length <= read.reduce((n, w) => n + w.text.length, 0) && t !== of.sort((a, b) => a.x0 - b.x0).map(w => w.text).join('')) continue
    joins[i].of = []
    Object.assign(read[0], b, { text: t, sure })
    for (const w of read.slice(1)) taken.splice(taken.findIndex(o => o === w), 1)
    for (const w of of) if (!w.text) left.splice(left.indexOf(w), 1)
  }
  // "11" stands far apart, and looks like letters
  const lone = (w: Word, but?: Word) => !taken.some(o => o !== w && o !== but && across(o, w) > .4 * Math.min(o.y1 - o.y0, w.y1 - w.y0) && along(o, w) > -high)
  for (const w of taken) if (/^[1lI|]{2,3}$/.test(w.text) && lone(w)) w.text = w.text.replace(/./g, '1')
  for (const w of [...taken]) if (/^\d$/.test(w.text) && taken.includes(w)) {
    const o = taken.find(o => o !== w && /^\d$/.test(o.text) && o.x0 > w.x0 && across(o, w) > high * .5 && along(o, w) > -high * (.25 + .15 * (+(w.text === '1') + +(o.text === '1'))))
    if (o && lone(w, o) && lone(o, w)) { Object.assign(w, { x1: o.x1, y0: Math.min(w.y0, o.y0), y1: Math.max(w.y1, o.y1), text: w.text + o.text }); taken.splice(taken.indexOf(o), 1) }
  }
  // The point after a number, read by itself
  for (const p of taken.filter(w => /^[.)]$/.test(w.text))) {
    const w = taken.find(w => /^\d{1,3}$/.test(w.text) && across(w, p) > 0 && along(w, p) <= 2 && along(w, p) > -high * .35)
    if (w && !taken.some(o => o !== w && o !== p && across(o, p) > 0 && along(o, p) > -high * .3)) { Object.assign(w, { x0: Math.min(w.x0, p.x0), x1: Math.max(w.x1, p.x1), text: w.text + p.text }); taken.splice(taken.indexOf(p), 1) }
  }
  listed(taken, left, high)
  counted(taken, left, high, taken.reduce((n, w) => n + count(w.text, HEBREW) - count(w.text, /[A-Za-z]/g), 0) > 0)
  // Letters that the other model is not sure of may be Hebrew
  const between = (w: Word) => { const row = taken.filter(o => o !== w && across(o, w) > .5 * Math.min(o.y1 - o.y0, w.y1 - w.y0) && along(o, w) > -high); return row.length > 1 && row.every(o => count(o.text, HEBREW) > 1) }
  const doubted = taken.filter(w => /[A-Za-z]/.test(w.text) && w.text.length > 1 && w.sure < .6 || w.sure < .6 && !count(w.text, HEBREW) && w.x1 - w.x0 > (w.y1 - w.y0) * .75 * w.text.replace(/[.,:;'|)(]/g, '').length || /[A-Za-z]{2}/.test(w.text) && !/\d/.test(w.text) && ( w.sure < .8 && /^[a-z]{2,4}$/.test(w.text) && between(w))), wide: Word[] = [...left.filter(p => p.x1 - p.x0 > (p.y1 - p.y0) * .9), ...doubted]
  for (const [i, { text, sure }] of (wide.length ? await more.hebrew(wide.map(box)) : []).entries()) {
    const t = inner(plain(text), known), all = t.split(/\s+/), good = all.filter(w => { const only = w.replace(/^[^א-ת]+|[^א-ת]+$/g, ''); return only.length > 1 && (has(only, known) || has(only.replace(/ס$/, 'ם').replace(/צ$/, 'ץ'), known)) })
    if (sure > .4 && good.length * 2 > all.length) { if (i < wide.length - doubted.length) taken.push({ ...wide[i], text: t, sure, line: 0, score: sure }); else Object.assign(wide[i], { text: t, sure }) }
  }
}

/**
 * Two readings of a page as one: each word from the model that is the surer of it.
 * The lines are those that the Hebrew model saw, as it goes from right to left when
 * there are columns.
 */
export async function together(hebrew: Raw[], latin: Raw[], known: (word: string) => boolean, near: Near, more?: More): Promise<Line[]> {
  const h = seen(hebrew, true), l = seen(latin, false), taken: Seen[] = []
  // Where both see as many digits, those of the other model were right each time, however sure the Hebrew one is of its own: it takes a 3 for a 5
  const shape = (w: Word) => /^\d[\d.,/:-]*$/.test(w.text) ? w.text.replace(/\d/g, '0') : ''
  for (const w of h) if (shape(w)) { const o = l.find(o => shape(o) === shape(w) && o.sure > (w.text.length < 3 ? .05 : .5) && same(o, w)); if (o) { o.score = Math.max(o.score, w.score); w.score = 0 } }
  for (const w of [...h, ...l].sort((a, b) => b.score - a.score)) {
    const over = taken.filter(t => same(t, w))
    // The place of a date is often given too wide, and reaches into the word beside it
    if (over.length === 1 && w.sure > .8 && /^\d[\d.,/:-]{2,}\d$/.test(w.text) && count(over[0].text, HEBREW) > 1 && along(over[0], w) < .4 * Math.min(over[0].x1 - over[0].x0, w.x1 - w.x0)) { if (w.x0 < over[0].x0) w.x1 = over[0].x0; else w.x0 = over[0].x1 } else if (over.length) continue
    taken.push(w)
  }
  // A short word between English words is English, whatever the Hebrew model makes of it
  const latinPage = taken.reduce((n, w) => n + count(w.text, /[A-Za-z]/g) - 4 * count(w.text, HEBREW), 0) > 0, foreign = (w: Seen) => /[A-Za-z]{2}/.test(w.text) && !count(w.text, HEBREW)
  const latinOnly = taken.reduce((n, w) => n + count(w.text, /[A-Za-z]/g) - 20 * count(w.text, HEBREW), 0) > 100
  for (const [i, w] of taken.entries()) {
    if (!count(w.text, HEBREW)) continue
    // On a page of English there may be a Hebrew name, but not two letters or a word that is hardly seen
    if (latinOnly && (w.sure < .8 || count(w.text, HEBREW) < 3)) { const o = l.find(o => same(o, w) && /[A-Za-z]{2}/.test(o.text) && o.sure > .1); if (o) { taken[i] = { ...o, text: o.text.trim() }; continue } }
    if (w.text.length > 3) continue
    const row = taken.filter(o => o !== w && across(o, w) > .5 * Math.min(o.y1 - o.y0, w.y1 - w.y0) && along(o, w) > -1.5 * (w.y1 - w.y0)), before = row.filter(o => o.x1 <= w.x0 + 2), after = row.filter(o => o.x0 >= w.x1 - 2), other = l.find(o => same(o, w) && /^[A-Za-z]+[.,;:]?$/.test(o.text) && o.sure > .4)
    if (other && (latinPage || row.length && before.every(foreign) && after.every(foreign))) taken[i] = other
  }
  // Nor are two letters on a page of Hebrew English, where the other model saw a word that there is
  if (!latinPage) for (const [i, w] of taken.entries()) if (w.sure < .8 && /^[A-Za-z]{2,3}$/.test(w.text)) { const o = h.find(o => same(o, w) && /^[א-ת]{2,4}$/.test(o.text) && o.sure > .35 && has(o.text.replace(/ס$/, 'ם').replace(/צ$/, 'ץ'), known)); if (o) taken[i] = o }
  // What the Hebrew model made of an address or a number is easily told from words. The other one reads it again from near.
  const odd = taken.filter(w => isOdd(w)), again = await near(odd.map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })))
  odd.forEach((w, i) => { const { text, sure } = again[i], t = plain(text); if (sure > .5 && count(t, OTHER) > t.length * .6) { w.text = t; w.sure = sure } })
  // No sign is that much wider than it is high: there is nothing where this one is said to be
  for (const w of [...taken]) if ((/^\d$/.test(w.text) || w.sure < .5 && /^[א-ת]$/.test(w.text)) && w.x1 - w.x0 > 1.3 * (w.y1 - w.y0)) taken.splice(taken.indexOf(w), 1)
  if (more && taken.length) await addMissed(taken, known, near, more)
  for (const w of [...taken]) {
    const at = joint(w.text, known), cut = w.x1 - (w.x1 - w.x0) * at / w.text.length
    if (at) { const i = h.indexOf(w), rest = { ...w, x1: cut, text: w.text.slice(at) }; Object.assign(w, { x0: cut, text: w.text.slice(0, at) }); taken.push(rest); if (i >= 0) h.push(rest) }
  }
  // A line that is drawn is read as one letter over and over
  for (const w of [...taken]) if (w.sure < .02 && /([א-ת])\1{3}/.test(w.text)) taken.splice(taken.indexOf(w), 1)
  const before = taken.map(w => w.text)
  if (more) { await readAgain(taken, known, more); await countAgain(taken, near) }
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
  // On a page whose sums have a point, a comma before the last two digits is that point, and a point before three more is a comma
  const cents = (sign: RegExp) => taken.filter(w => sign.test(w.text)).length
  if (cents(/\d\.\d\d$/) > 1 && cents(/\d\.\d\d$/) > cents(/\d,\d\d$/)) for (const w of taken) w.text = w.text.replace(/^([₪$€]?\d{1,3}(?:[.,]\d{3})*)[.,](\d\d)$/, (_, all: string, end: string) => `${all.replace(/\./g, ',')}.${end}`)
  // The mistakes of a typeface are counted as they were made
  const mended = mender(before, known), page = taken.reduce((s, w) => s + count(w.text, HEBREW) - count(w.text, /[A-Za-z]/g), 0) >= 0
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
    return { rtl, words: rtl ? asRead(row).map(w => ({ ...w, text: turnedMarks(w.text) })) : row.map((w, i) => i || !/^[.)]\d{1,2}$/.test(w.text) ? w : { ...w, text: w.text.slice(1) + w.text[0] }) }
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
const turnedMarks = (t: string) => /^[.,;:]+[([]?[A-Za-z0-9]/.test(t) && !count(t, HEBREW) ? t.replace(/^([.,;:]+)(.*)$/, '$2$1') : t

export const textOf = (lines: Line[]) => lines.map(l => l.words.map(w => w.text).join(' ')).join('\n')
