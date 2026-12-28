import type { Rect } from '../store/types'
import type { ReadLine, Way } from '../read/order'
import type { Note } from './notes'
import { bandsOf } from './tables'

export interface Look { font: string; serif: boolean; size: number; bold: boolean; italic: boolean; under: boolean; color: string; /** The colour it was marked with */ shade?: string; /** Of a line, and what of it is under the letters, next to its size */ natural: number; drop: number; /** Written small, over the line or under it */ rise?: 'up' | 'down'; /** Struck out */ strike?: boolean }
/** Text in one look. A tab is a stretch of its own. */
export interface Bit { text: string; look: Look; /** It is the mark of this note */ note?: Note }
export type Align = 'start' | 'center' | 'end' | 'both'
export interface Ruled { edge: { thick: number; color: string }; gap: number }
export interface Para {
  kind: 'para'; way: Way; align: Align; bits: Bit[]; rect: Rect
  /** Size of most of it, from line to line, and where the letters of its first and last lines stand */
  size: number; pitch: number; first: number; last: number; rows: number
  /** Up to which letter of the text each of its lines went, and how wide each was */
  ends: number[]; wide: number[]
  /** How far it is from the edge it begins at, its first line apart, and where its tabs stop */
  indent: number; lead: number; tabs: number[]
  mark?: { text: string; look: Look; kind: 'bullet' | 'number' | 'letter'; at: number; before: string; after: string; /** Only a space is between it and the text */ close?: boolean }
  /** The same with its mark in it, where that turns out to be a part of the text; whether its lines stand under the text and not under the mark */
  whole?: Bit[]; hung?: boolean
  /** The room there can be at most, by the words that went to the next line */
  most?: number
  /** 1 is the biggest */
  heading?: number
  /** Lines across the page over it and under it, and how far */
  over?: Ruled; under?: Ruled
  /** Its last line has no room for the word that comes next, so it may go on elsewhere */
  full: boolean
}

const MARK = /^\s*([•●▪■◦○‣·➢✓❖□*–-]|\(?(\d{1,3}|[א-ת]{1,2}|[a-zA-Z])[.)])\s+(?=\S)/
const LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת'
const END = /[.!?:;]["')\]]?\s*$/
/** How wide a letter is, more or less, next to the size. */
const guess = (c: string) => /[ilj.,:;'|!\s]/.test(c) ? 0.26 : /[ftrI()\-יון"]/.test(c) ? 0.33 : /[mMW@%]/.test(c) ? 0.87 : /[A-Zw]/.test(c) ? 0.68 : /[גזנ]/.test(c) ? 0.42 : /[שםס]/.test(c) ? 0.62 : 0.54
/** How wide letters are in each look, learned from what is printed. */
export type Gauge = (s: string, look: number) => number
export function gaugeOf(runs: Array<{ str: string; width: number; size?: number; look?: number }>): Gauge {
  const all = new Map<number, Map<string, number>>()
  for (const look of new Set(runs.map(r => r.look ?? 0))) {
    const wide = new Map<string, number>(), own = runs.filter(r => (r.look ?? 0) === look && r.size && r.str.trim()).slice(0, 400)
    for (let turn = 0; turn < 24; turn++) for (const r of own) {
      const n = new Map<string, number>()
      for (const c of r.str) n.set(c, (n.get(c) ?? 0) + 1)
      let sum = 0, square = 0
      for (const [c, k] of n) { sum += (wide.get(c) ?? guess(c)) * k; square += k * k }
      const off = (r.width / r.size! - sum) / square * 0.6
      for (const [c, k] of n) wide.set(c, Math.min(1.6, Math.max(0.1, (wide.get(c) ?? guess(c)) + off * k)))
    }
    all.set(look, wide)
  }
  return (s, look) => { let n = 0; for (const c of s) n += all.get(look)?.get(c) ?? guess(c); return n }
}
const middle = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1]
const lengthOf = (bits: Bit[]) => bits.reduce((n, b) => n + b.text.length, 0)
export const plainText = (bits: Bit[]) => bits.map(b => b.text).join('').replace(/\s+/g, ' ').trim()

/** Lines that stand side by side, as one row. */
interface Row { parts: ReadLine[]; x0: number; x1: number; base: number; size: number; way: Way; text: string; height: number; top: number; spread?: boolean }

const rowsOf = (lines: ReadLine[], way: Way): Row[] => bandsOf(lines).map(b => {
  const parts = b.lines.sort((x, y) => way === 'rtl' ? y.rect.x - x.rect.x : x.rect.x - y.rect.x), main = parts.flatMap(p => p.pieces).reduce((a, b) => b.width > a.width ? b : a)
  return { parts, x0: Math.min(...parts.map(p => p.rect.x)), x1: Math.max(...parts.map(p => p.rect.x + p.rect.width)), base: Math.max(...parts.map(p => p.rect.y + p.rect.height - 0.25 * main.size)), size: main.size, way: parts.length > 1 || !/\p{L}/u.test(parts[0].text) ? way : parts[0].way, text: parts.map(p => p.text.trim()).join(' '), height: Math.max(...parts.map(p => p.rect.height)), top: Math.min(...parts.map(p => p.rect.y)) }
})

/** The room text has. `seen`: how far any of it goes, where the room was guessed to be wider */
export interface Room { x0: number; x1: number; seen?: { x0: number; x1: number }; /** Wider than this from the edge it begins at, another word would have gone into some line */ most?: number; /** Where a picture takes some of it */ cuts?: Array<{ y0: number; y1: number; x0: number; x1: number }> }
/** A dot that was drawn and not written. */
export interface Dot { rect: Rect; used?: boolean }
export interface Habits { /** From line to line, next to the size */ pitch: number; /** Whether whole lines reach both edges */ both: boolean; way: Way; /** Lines whose spaces were made wider, to reach the edge */ wider?: Array<{ y: number; x0: number; x1: number }> }

/** What goes on in the next line. A word that was cut with a hyphen is one word, and may be cut there again. */
export function glue(last: Bit, next: string) {
  if (/\p{Script=Latin}*\p{Ll}{2}-$/u.test(last.text) && /^(?=\p{Script=Latin})\p{Ll}{2}/u.test(next)) last.text = last.text.slice(0, -1) + SOFT
  else if (!/[^\s][-־]$/.test(last.text)) last.text += ' '
}
export const SOFT = '\u00ad'

/** Bits of a row, with tabs where it is apart. */
function bitsOf(row: Row, looks: Look[]): Bit[] {
  const out: Bit[] = [], add = (text: string, look: Look) => { if (!text) return; const last = out[out.length - 1]; if (last && last.look === look && text !== '\t' && last.text !== '\t') last.text += text; else out.push({ text, look }) }
  row.parts.forEach((part, n) => {
    const own = part.pieces
    // What is between them is not lined, though each of them may be
    if (n) { const l = looks[own[0].look ?? 0]; add(row.spread ? ' ' : '\t', !row.spread && (l.under || l.strike || l.shade) ? { ...l, under: false, strike: undefined, shade: undefined } : l) }
    own.forEach((p, i) => add(part.text.slice(p.at, own[i + 1]?.at ?? part.text.length).replace(/\s+/g, ' '), looks[p.look ?? 0]))
  })
  if (out[0]) out[0].text = out[0].text.replace(/^ +/, '')
  const last = out[out.length - 1]
  if (last) last.text = last.text.replace(/ +$/, '')
  return out.filter(b => b.text)
}
const cut = (bits: Bit[], n: number): Bit[] => { const out: Bit[] = []; for (const b of bits) { if (n >= b.text.length) { n -= b.text.length; continue } out.push({ ...b, text: b.text.slice(n) }); n = 0 } if (out[0]) out[0].text = out[0].text.replace(/^\s+/, ''); return out.filter(b => b.text) }

/** What a page does usually, from the lines that go on one under the other. */
export function habitsOf(rows: Array<{ base: number; size: number; x0: number; x1: number; text: string }>, room: Room, way: Way): Habits {
  const steps: number[] = []; let full = 0, wide = 0
  rows.forEach((r, i) => {
    // The one under it, where two columns stand beside each other
    const next = rows.slice(i + 1).find(o => Math.min(o.x1, r.x1) - Math.max(o.x0, r.x0) > 0.3 * Math.min(o.x1 - o.x0, r.x1 - r.x0))
    if (!next) return
    const step = (next.base - r.base) / Math.max(r.size, next.size)
    if (step > 0.9 && step < 2.4 && Math.abs(r.size - next.size) < 0.6) steps.push(step)
    if (r.x1 - r.x0 > (room.x1 - room.x0) * 0.86) { wide++; if (r.x0 - room.x0 < 1.2 && room.x1 - r.x1 < 1.2) full++ }
  })
  // The nearest lines are those of one paragraph
  steps.sort((a, b) => a - b)
  return { pitch: steps.length ? steps[Math.floor(steps.length * 0.3)] : 1.35, both: wide > 2 && full > wide * 0.5, way }
}
export const rowsIn = rowsOf

/** The lines of a column, or of a cell, joined into what was written. */
export function parasOf(lines: ReadLine[], room: Room, habits: Habits, looks: Look[], gauge: Gauge, dots: Dot[] = []): Para[] {
  const rows = rowsOf(lines, habits.way), wide = room.x1 - room.x0
  // A line in the other language that begins where the page begins goes the way of the page
  for (const r of rows) if (r.way !== habits.way) { const from = habits.way === 'rtl' ? room.x1 - r.x1 : r.x0 - room.x0, to = habits.way === 'rtl' ? r.x0 - room.x0 : room.x1 - r.x1; if (from < r.size * 0.5 && to > r.size * 2) r.way = habits.way }
  // Words spread over the whole line are apart, and are a line all the same
  if (habits.both) for (const r of rows) if (r.parts.length > 1 && r.x0 - room.x0 < 1.8 && room.x1 - r.x1 < 1.8 && !r.parts.some(p => p.rect.width < r.size * 0.8) && r.parts.filter(p => /\S\s+\S|_{3}/.test(p.text)).length < Math.max(1, r.parts.length / 2 - 0.5)) r.spread = true
  const out: Array<{ rows: Row[]; mark?: Para['mark']; skip: number; textAt: number }> = []
  const roomOf = (r: Row) => room.cuts?.find(c => r.base > c.y0 && r.base < c.y1) ?? room
  const start = (r: Row, way: Way) => way === 'rtl' ? roomOf(r).x1 - r.x1 : r.x0 - roomOf(r).x0, end = (r: Row, way: Way) => way === 'rtl' ? r.x0 - roomOf(r).x0 : roomOf(r).x1 - r.x1
  const boldAll = (r: Row) => r.parts.every(p => p.pieces.every(q => !q.str.trim() || looks[q.look ?? 0].bold))
  for (const r of rows) {
    const p = out[out.length - 1], prev = p?.rows[p.rows.length - 1], way = p ? p.rows[0].way : r.way
    const found = MARK.exec(r.text), piece = r.parts[0].pieces[0]
    let mark: Para['mark'], skip = 0, textAt = 0
    const dot = dots.find(d => !d.used && d.rect.y + d.rect.height / 2 > r.base - r.size * 0.9 && d.rect.y + d.rect.height / 2 < r.base + r.size * 0.15 && (r.way === 'rtl' ? d.rect.x > r.x1 - 1 && d.rect.x < r.x1 + r.size * 3 : d.rect.x + d.rect.width < r.x0 + 1 && d.rect.x > r.x0 - r.size * 3))
    if (dot) { dot.used = true; mark = { text: '•', look: looks[piece.look ?? 0], kind: 'bullet', at: r.way === 'rtl' ? room.x1 - dot.rect.x - dot.rect.width : dot.rect.x - room.x0, before: '', after: '' }; textAt = start(r, r.way) }
    else if (found) {
      const body = found[2], text = found[1]
      mark = { text, look: looks[piece.look ?? 0], kind: !body ? 'bullet' : /\d/.test(body) ? 'number' : 'letter', at: start(r, r.way), before: text.startsWith('(') ? '(' : '', after: body ? text[text.length - 1] : '' }
      skip = found[0].length
      // Where the text begins after its mark
      const next = r.parts[0].pieces.find(q => q.at >= skip - 0.5), own = r.parts[0].pieces.length > 1 && r.parts[0].pieces[1].at < skip - 0.5 ? null : piece
      if (own && own.at <= 0 && own.str.trim().length > skip) mark.close = true
      textAt = next ? (r.way === 'rtl' ? room.x1 - next.x - next.width : next.x - room.x0) : r.parts[1] ? start({ ...r, x0: r.parts[1].rect.x, x1: r.parts[1].rect.x + r.parts[1].rect.width }, r.way) : mark.at + (own ? gauge(r.text.slice(0, skip), piece.look ?? 0) * r.size : r.size * 1.2 * Math.max(1, text.length * 0.6))
    }
    const goesOn = () => {
      if (!p || !prev || mark || (r.parts.length > 1 && !r.spread) || (prev.parts.length > 1 && !prev.spread)) return false
      if (Math.abs(r.size - prev.size) > 0.7) return false
      // A line that begins with a raised number is a note, and the one before it was another
      if (looks[piece.look ?? 0].rise === 'up' && /^(\d{1,3}|[*†‡§]{1,3})$/.test(piece.str.trim())) return false
      const step = r.base - prev.base, usual = p.rows.length > 1 ? prev.base - p.rows[p.rows.length - 2].base : Math.max(habits.pitch, 1) * Math.max(r.size, prev.size)
      if (step <= r.size * 0.5 || step > usual * 1.13 + 0.8 && (p.rows.length > 1 || step > usual * 1.18 + 1)) return false
      if (p.rows.length === 1 && boldAll(prev) !== boldAll(r) && prev.text.length < 90) return false
      const s0 = start(prev, way), e0 = end(prev, way), s1 = start(r, way), first = r.text.split(' ')[0], word = gauge(first, r.parts[0].pieces[0].look ?? 0) * r.size * 1.01
      const centred = !p.mark && Math.abs(s0 - e0) < 3 && s0 > r.size && Math.abs(s1 - end(r, way)) < 3 && Math.abs(s1 - s0) > 1.5
      // The next word would have had room there, so the line was ended on purpose
      const less = room.seen ? (way === 'rtl' ? room.seen.x0 - room.x0 : room.x1 - room.seen.x1) : 0
      if (word + prev.size * gauge(' ', prev.parts[0].pieces[0].look ?? 0) < (centred ? s0 + e0 : e0 - less) - 1) return false
      const from = p.mark ? p.textAt : start(p.rows[0], way)
      if (p.rows.length === 1) return centred || Math.abs(s1 - from) < r.size * 3 || s1 < from + 2
      return centred || Math.abs(s1 - start(p.rows[1], way)) < r.size * 0.8
    }
    if (goesOn()) p.rows.push(r)
    else out.push({ rows: [r], mark, skip, textAt })
  }
  return out.map(({ rows, mark, skip, textAt }): Para => {
    const way = rows.length > 1 ? (rows.filter(r => r.way === 'rtl').reduce((n, r) => n + r.text.length, 0) * 2 >= rows.reduce((n, r) => n + r.text.length, 0) ? 'rtl' : 'ltr') : rows[0].way
    const s = rows.map(r => start(r, way)), e = rows.map(r => end(r, way)), size = rows[0].size, range = (n: number[]) => Math.max(...n) - Math.min(...n), body = e.slice(0, -1), last = rows[rows.length - 1]
    let align: Align = 'start'
    const s1 = mark ? s.slice(1) : s
    if (rows[0].parts.length > 1 && !rows[0].spread) align = 'start'
    else if (rows.length > 1) {
      const mids = s.map((v, i) => v - e[i]), hang = s.slice(1)
      if (range(mids) < 3 && Math.abs(mids[0]) < 4 && Math.max(...s) > size && range(s) > 1.5) align = 'center'
      else if (range(e) < 1.6 && e[0] < 2 && range(s) > size * 1.5 && !(rows.length > 2 ? range(hang) < 1.6 : habits.both && s[1] < 1.6 && s[0] < size * 4)) align = 'end'
      else if (range(body) < 1.6 && body[0] < 1.6 && (rows.length > 2 || habits.both || habits.wider?.some(w => Math.abs(w.y - rows[0].base) < size * 0.3 && w.x0 < rows[0].x1 && w.x1 > rows[0].x0)) && (hang.length < 2 || range(hang) < 1.6)) align = 'both'
    } else if (!mark) {
      if (Math.abs(s[0] - e[0]) < Math.max(3, size * 0.35) && s[0] > size * 1.2) align = 'center'
      else if (e[0] < 2.5 && s[0] > Math.max(wide * 0.3, size * 3)) align = 'end'
      else if (habits.both) align = 'both'
    } else if (habits.both) align = 'both'
    const bits: Bit[] = [], ends: number[] = []
    rows.forEach((r, i) => {
      const own = bitsOf(r, looks), before = bits[bits.length - 1]
      if (i && before && own[0]) glue(before, own[0].text)
      for (const b of own) { const l = bits[bits.length - 1]; if (l && l.look === b.look && l.text !== '\t' && b.text !== '\t') l.text += b.text; else bits.push(b) }
      ends.push(lengthOf(bits))
    })
    const own = skip ? cut(bits, skip) : bits, less = ends[ends.length - 1] - lengthOf(own)
    const rest = Math.min(...(s1.length ? rows.length > 1 && !mark ? s.slice(1) : s1 : [textAt])), indent = align === 'center' || align === 'end' ? 0 : mark ? (rows.length > 1 && Math.abs(s[1] - textAt) < size * 0.6 ? s[1] : textAt) : rows.length > 1 ? rest : s[0]
    const tabs = (rows[0].spread ? [] : rows[0].parts.slice(1)).map(p => way === 'rtl' ? roomOf(rows[0]).x1 - p.rect.x - p.rect.width : p.rect.x - roomOf(rows[0]).x0)
    const gaps = rows.slice(1).map((r, i) => r.base - rows[i].base)
    return {
      kind: 'para', way, align, bits: own, ends: ends.map(n => n - less), wide: rows.map(r => r.x1 - r.x0), size, pitch: !gaps.length ? 0 : range(gaps) < size * 0.25 ? (last.base - rows[0].base) / gaps.length : middle(gaps), first: rows[0].base, last: last.base, rows: rows.length,
      indent: Math.max(0, indent), lead: align === 'center' || align === 'end' || mark ? 0 : s[0] - Math.max(0, indent), tabs, mark, whole: skip ? bits : undefined, most: align === 'start' && rows.length > 1 && !rows.some(r => r.parts.length > 1) ? Math.min(...rows.slice(1).map((r, i) => wide - end(rows[i], way) + (gauge(' ', 0) + gauge(r.text.split(' ')[0], r.parts[0].pieces[0].look ?? 0)) * r.size)) : undefined, hung: rows.length > 1 ? Math.abs(s[1] - textAt) < Math.abs(s[1] - s[0]) : undefined,
      full: !END.test(last.text) && end(last, way) < Math.max(size * 5, wide * 0.15) && align !== 'center',
      rect: { x: Math.min(...rows.map(r => r.x0)), y: rows[0].top, width: Math.max(...rows.map(r => r.x1)) - Math.min(...rows.map(r => r.x0)), height: last.top + last.height - rows[0].top },
    }
  })
}

/** Which marks are of a list, and which are a part of the text: a heading with a number, or a sentence that begins with one. */
export function settleMarks(paras: Para[]) {
  const marked = paras.filter(p => p.mark), follows = (a: Para, b: Para) => a.mark!.kind === b.mark!.kind && Math.abs(a.mark!.at - b.mark!.at) < a.size && (a.mark!.kind === 'bullet' ? a.mark!.text === b.mark!.text : countOf(b.mark!) === countOf(a.mark!) + 1)
  const dark = (p: Para) => (p.whole ?? p.bits).every(b => b.look.bold || !b.text.trim())
  const close = (run: Para[]) => {
    const own = run, next = paras.slice(paras.indexOf(own[0]), paras.indexOf(own[own.length - 1])).every(p => p.mark || own.includes(p))
    if (!own.length || !own[0].whole) return
    const hung = own.filter(p => p.hung).length, not = own.filter(p => p.hung === false).length
    // Headings that are numbered have text between them
    if (own[0].mark!.kind === 'bullet' ? not <= hung : hung > not || (hung === not && next && own.length > 1 && !own.every(dark))) return
    for (const p of own) { const more = lengthOf(p.whole!) - lengthOf(p.bits); p.ends = p.ends.map(n => n + more); p.bits = p.whole!; if (p.rows === 1) p.indent = p.mark!.at; else if (p.hung === false) { p.indent = Math.min(p.indent, p.mark!.at); p.lead = 0 } else p.lead = p.mark!.at - p.indent; p.mark = undefined }
  }
  // A list goes on after the lists that are inside it
  const open: Para[][] = []
  for (const p of marked) {
    while (open.length && !follows(open[open.length - 1][open[open.length - 1].length - 1], p) && p.mark!.at < open[open.length - 1][0].mark!.at + p.size) close(open.pop()!)
    if (open.length && follows(open[open.length - 1][open[open.length - 1].length - 1], p)) open[open.length - 1].push(p); else open.push([p])
  }
  while (open.length) close(open.pop()!)
  for (const p of paras) p.whole = undefined
  // The items of a list begin where those of them do that go on under their text
  for (let i = 0; i < paras.length; i++) {
    if (!paras[i].mark) continue
    const own = [paras[i]]
    while (paras[i + 1]?.mark && Math.abs(paras[i + 1].mark!.at - own[0].mark!.at) < own[0].size) own.push(paras[++i])
    const sure = own.filter(p => p.hung).map(p => p.indent), at = middle(sure.length ? sure : own.map(p => p.indent)), mark = middle(own.map(p => p.mark!.at))
    for (const p of own) if (Math.abs(p.indent - at) < p.size) { p.indent = at; if (Math.abs(p.mark!.at - mark) < p.size * 0.7) p.mark!.at = mark }
  }
}

/** The number a mark says, to know which follows which. */
export function countOf(mark: NonNullable<Para['mark']>): number {
  const s = mark.text.replace(/[().]/g, '')
  if (mark.kind === 'number') return +s
  if (mark.kind === 'bullet') return 0
  if (/[א-ת]/.test(s)) return [...s].reduce((n, c) => { const i = LETTERS.indexOf(c.replace('ך', 'כ').replace('ם', 'מ').replace('ן', 'נ').replace('ף', 'פ').replace('ץ', 'צ')); return n + (i < 10 ? i + 1 : i < 19 ? (i - 8) * 10 : (i - 17) * 100) }, 0)
  return s.toLowerCase().charCodeAt(0) - 96
}
