import { create } from 'zustand'
import { useAnnotationsStore, usePDFStore } from '../store'
import type { Rect } from '../store/types'
import { bounds } from '../edit/geometry'
import { readText, type Read } from '../edit/pageText'
import { boxesOn, seenOn, type Spot } from './selection'
import { reveal } from './reveal'
import type { Way } from './order'

export interface Hit {
  page: number
  /** In the print, or on something that was added to the page */
  at: { from: Spot; to: Spot } | { rect: Rect }
  way: Way
  /** What stands before it, itself, and what comes after */
  says: [string, string, string]
}
interface Search {
  query: string
  /** Not inside longer words */
  whole: boolean
  hits: Hit[]
  /** -1 until one is chosen */
  active: number
  busy: boolean
  /** Why there is nothing to be found, whatever is looked for */
  mute: 'no-text' | 'unreadable' | null
}
const NOTHING = { query: '', hits: [], active: -1, busy: false, mute: null }
export const useSearch = create<Search>()(() => ({ ...NOTHING, whole: false }))

/** More than this nobody looks through. */
const MOST = 3000

const SAME: Record<string, string> = { '־': '-', '‐': '-', '‑': '-', '–': '-', '—': '-', '״': '"', '“': '"', '”': '"', '„': '"', '׳': "'", '‘': "'", '’': "'" }
/** As it is looked for: without points and accents, and with one kind of quotation marks and hyphens. */
export function plain(s: string, each?: (i: number) => void): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    let c = SAME[s[i]] ?? s[i].normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    if (!c.trim() && c) c = out.endsWith(' ') ? '' : ' '
    for (let k = 0; k < c.length; k++) each?.(i)
    out += c
  }
  return out
}

/** The whole page as one text, and where each letter of it is. */
interface Flat { text: string; line: number[]; at: number[] }
const flats = new WeakMap<Read, Flat>()
export function flat(read: Read): Flat {
  const done = flats.get(read)
  if (done) return done
  const out: Flat = { text: '', line: [], at: [] }
  read.lines.forEach((l, n) => {
    if (out.text && !out.text.endsWith(' ')) { out.text += ' '; out.line.push(n - 1); out.at.push(read.lines[n - 1].text.length) }
    out.text += plain(l.text, i => { out.line.push(n); out.at.push(i) })
  })
  flats.set(read, out)
  return out
}

const letter = /[\p{L}\p{N}]/u
function* places(text: string, q: string, whole: boolean) {
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + q.length)) {
    if (!whole || !(letter.test(text[i - 1] ?? '') || letter.test(text[i + q.length] ?? ''))) yield i
  }
}

const AROUND = 34
/** Some of the words before and after, cut between words. */
function says(before: string, word: string, after: string): Hit['says'] {
  const b = before.length > AROUND ? before.slice(-AROUND).replace(/^\S*\s/, '…') : before
  const a = after.length > AROUND * 2 ? after.slice(0, AROUND * 2).replace(/\s\S*$/, '…') : after
  return [b, word, a]
}

function onPage(page: number, read: Read, q: string, whole: boolean): Hit[] {
  const { text, line, at } = flat(read), { lines } = read, seen = seenOn(page), out: Hit[] = []
  for (const i of places(text, q, whole)) {
    const end = i + q.length - 1, from = { page, line: line[i], at: at[i] }, to = { page, line: line[end], at: at[end] + 1 }
    const a = lines[from.line], b = lines[to.line], start = seen(a, from.at, a === b ? to.at : a.text.length)
    // Not where any letter of it is covered
    if (start.length !== 1 || start[0][0] !== from.at || a === b && start[0][1] !== to.at) continue
    const word = a === b ? a.text.slice(from.at, to.at) : `${a.text.slice(from.at)} ${b.text.slice(0, to.at)}`
    out.push({ page, at: { from, to }, way: a.way, says: says(a.text.slice(0, from.at), word, b.text.slice(to.at)) })
  }
  // And what was written on it here
  for (const o of useAnnotationsStore.getState().annotations) {
    if (o.pageIndex !== page || !(o.type === 'textbox' && !o.gone || o.type === 'sticky')) continue
    const there: number[] = [], mine = plain(o.content, i => there.push(i))
    for (const i of places(mine, q, whole)) {
      const a = there[i], b = there[i + q.length - 1] + 1
      out.push({ page, at: { rect: bounds(o) }, way: /[֐-׿]/.test(o.content) ? 'rtl' : 'ltr', says: says(o.content.slice(0, a), o.content.slice(a, b), o.content.slice(b)) })
    }
  }
  return out
}

let run = 0
async function look(jump: boolean) {
  const mine = ++run, { query, whole } = useSearch.getState(), q = plain(query).trim()
  const { pdfDoc, pageOrder, currentPage } = usePDFStore.getState()
  if (!q || !pdfDoc) { useSearch.setState({ hits: [], active: -1, busy: false, mute: null }); return }
  useSearch.setState({ busy: true })
  // From where the reader is, and around
  const here = Math.max(0, pageOrder.indexOf(currentPage)), order = [...pageOrder.slice(here), ...pageOrder.slice(0, here)]
  const found = new Map<number, Hit[]>()
  let count = 0, text = false, painted = false, first: Hit | null = null, shown = performance.now()
  const show = (busy: boolean) => {
    const hits = pageOrder.flatMap(p => found.get(p) ?? [])
    useSearch.setState({ hits, active: first ? hits.indexOf(first) : -1, busy, mute: busy || text || hits.length ? null : painted ? 'unreadable' : 'no-text' })
    shown = performance.now()
  }
  for (const page of order) {
    const read = await readText(pdfDoc, page)
    if (mine !== run) return
    text ||= read.raw.runs.length > 0
    painted ||= read.raw.painted > 0
    const hits = onPage(page, read, q, whole)
    if (hits.length) {
      found.set(page, hits)
      count += hits.length
      if (!first) { first = hits[0]; show(true); if (jump) goTo(first) }
    }
    if (count > MOST) break
    if (performance.now() - shown > 200) show(true)
  }
  show(false)
}

export const boxesFor = ({ at, page }: Hit): Rect[] => 'rect' in at ? [at.rect] : boxesOn(page, at.from, at.to)
function goTo(hit: Hit) { const [box] = boxesFor(hit); if (box) reveal(hit.page, box) }

let soon = 0
export function search(query: string) {
  useSearch.setState({ query, ...(query.trim() ? { busy: true } : {}) })
  clearTimeout(soon)
  soon = window.setTimeout(look, 140, true)
}
export function searchWhole(whole: boolean) { useSearch.setState({ whole }); look(true) }
export function choose(i: number) {
  const { hits } = useSearch.getState()
  if (!hits.length) return
  const active = (i + hits.length) % hits.length
  useSearch.setState({ active })
  goTo(hits[active])
}
export const step = (by: 1 | -1) => { const { active } = useSearch.getState(); choose(active < 0 ? 0 : active + by) }
export function endSearch() { run++; clearTimeout(soon); useSearch.setState(NOTHING) }

// The pages, or what is written on them, are not what they were
let again = 0
const changed = () => { if (!useSearch.getState().query.trim()) return; clearTimeout(again); again = window.setTimeout(look, 400, false) }
usePDFStore.subscribe((s, was) => { if (s.pdfDoc !== was.pdfDoc) endSearch(); else if (s.texts !== was.texts) { if (useSearch.getState().query.trim()) look(true) } else if (s.pageOrder !== was.pageOrder || s.pageInfos !== was.pageInfos) changed() })
useAnnotationsStore.subscribe((s, was) => { if (s.annotations !== was.annotations) changed() })
