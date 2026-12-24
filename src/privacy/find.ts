import { bounds } from '../edit/geometry'
import { readText, type Read } from '../edit/pageText'
import { flat, plain } from '../read/find'
import { boxesOf } from '../read/letters'
import { bitmapOf } from '../render/pages'
import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import type { Annotation, Rect, ShapeAnnotation } from '../store/types'
import { detailsIn, KINDS, sameAs, type Kind } from './details'
import { gapsOf, snapped, type Gap } from './snap'

/** A piece of a line of a page */
interface Piece { line: Rect; from: number; to: number }
interface Place { page: number; pieces: Piece[] }
/** One detail, wherever it is written. `says`: what stands before it the first time, itself, and what comes after */
export interface Detail { id: string; kind: Kind; says: [string, string, string]; places: Place[] }

const AROUND = 22
/** Some files have the full stop after a number in front of it. */
const cutBefore = (s: string) => (s.length > AROUND ? s.slice(-AROUND).replace(/^\S*\s/, '…') : s).replace(/(\s)[.,]$/, '$1')
const cutAfter = (s: string) => s.length > AROUND ? s.slice(0, AROUND).replace(/\s\S*$/, '…') : s

/** Whether covers lie on most of a piece already. */
const lidOn = (covers: Rect[]) => ({ line, from, to }: Piece) => {
  const y = line.y + line.height / 2
  return covers.reduce((sum, r) => y > r.y && y < r.y + r.height ? sum + Math.max(0, Math.min(to, r.x + r.width) - Math.max(from, r.x)) : sum, 0) > (to - from) * .8
}
export const coversOn = (all: Annotation[], page: number): Rect[] => all.flatMap(a => a.pageIndex !== page ? []
  : a.type === 'shape' && a.redact ? [bounds(a)] : a.type === 'textbox' && a.cover ? [a.cover.rect] : [])

/** What is found on a page. Whole words are taken, so that no digit is left out at the end of one. */
function onPage(page: number, read: Read, words: string[], known: Map<string, Kind>, covers: Rect[]) {
  const { text, line, at } = flat(read), lid = lidOn(covers), out: Array<{ kind: Kind; same: string; says: Detail['says']; place: Place }> = []
  for (const { kind, from, to } of detailsIn(text, words, known)) {
    const pieces: Piece[] = []
    for (let i = from; i < to;) {
      const n = line[i]
      let end = i
      while (end < to && line[end] === n) end++
      const l = read.lines[n]
      let a = at[i], b = at[end - 1] + 1
      while (a > 0 && l.text[a - 1].trim()) a--
      while (b < l.text.length && l.text[b].trim()) b++
      for (const r of boxesOf(l, a, b)) pieces.push({ line: l.rect, from: r.x, to: r.x + r.width })
      i = end
    }
    if (!pieces.length || pieces.every(lid)) continue
    const a = read.lines[line[from]].text, b = read.lines[line[to - 1]].text, whole = line[from] === line[to - 1] ? a.slice(at[from], at[to - 1] + 1) : `${a.slice(at[from])} ${b.slice(0, at[to - 1] + 1)}`
    out.push({ kind, same: `${kind}:${kind === 'words' || kind === 'mail' ? text.slice(from, to) : sameAs(text.slice(from, to))}`, says: [cutBefore(a.slice(0, at[from])), whole, cutAfter(b.slice(at[to - 1] + 1))], place: { page, pieces } })
  }
  return out
}

/** The personal details in the text of the open document that no cover lies on yet, by kind. `null`: it was called off. */
export async function findDetails(words: string[], live: () => boolean): Promise<Detail[] | null> {
  const { pdfDoc, pageOrder } = usePDFStore.getState(), found = new Map<string, Detail>(), looked = words.map(w => plain(w).trim()).filter(Boolean)
  if (!pdfDoc) return null
  // A number that is told by its name on one page is the same one where nothing tells it
  const known = new Map<string, Kind>()
  for (const page of pageOrder) {
    const { text } = flat(await readText(pdfDoc, page))
    if (!live()) return null
    for (const { kind, from, to } of detailsIn(text)) if (!['mail', 'maybe', 'company'].includes(kind)) known.set(sameAs(text.slice(from, to)), kind)
  }
  for (const page of pageOrder) {
    const read = await readText(pdfDoc, page)
    if (!live()) return null
    for (const { kind, same, says, place } of onPage(page, read, looked, known, coversOn(useAnnotationsStore.getState().annotations, page))) {
      const had = found.get(same)
      if (had) had.places.push(place)
      else found.set(same, { id: same, kind, says, places: [place] })
    }
  }
  const order = Object.keys(KINDS)
  return [...found.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
}

/** Two dots and a half to a unit tell the gap between two words from the one between two letters. */
const DOTS = 2.5
async function greyOf(pdfDoc: any, page: number) {
  const picture = await bitmapOf(pdfDoc, page, DOTS, usePDFStore.getState().pageInfos[page]?.rotation ?? 0, new AbortController().signal)
  if (!picture) return null
  const { width, height } = picture, canvas = Object.assign(document.createElement('canvas'), { width, height }), c = canvas.getContext('2d', { willReadFrequently: true })!
  c.drawImage(picture, 0, 0)
  picture.close()
  const rgba = c.getImageData(0, 0, width, height).data, data = new Uint8Array(width * height)
  for (let i = 0; i < data.length; i++) data[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8
  canvas.width = 0
  return { data, width, height }
}

/** Puts a cover on every place of these. All of them go with one undo. */
export async function coverDetails(details: Detail[]): Promise<number> {
  const { pdfDoc } = usePDFStore.getState(), { fillColor } = useUIStore.getState().styles.redact, pages = new Map<number, Piece[]>()
  for (const { places } of details) for (const { page, pieces } of places) pages.set(page, [...pages.get(page) ?? [], ...pieces])
  const covers: Array<Omit<ShapeAnnotation, 'id' | 'createdAt'>> = []
  for (const [page, pieces] of pages) {
    const grey = await greyOf(pdfDoc, page).catch(() => null), gaps = new Map<Rect, Gap[]>()
    for (const { line, from, to } of pieces) {
      if (grey && !gaps.has(line)) gaps.set(line, gapsOf(grey, line, DOTS))
      covers.push({ type: 'shape', shape: 'rect', pageIndex: page, rect: snapped(line, from, to, gaps.get(line) ?? []), strokeColor: 'transparent', fillColor, strokeWidth: 0, opacity: 1, redact: true })
    }
  }
  // The document was closed, or another one opened, meanwhile
  if (usePDFStore.getState().pdfDoc !== pdfDoc) return 0
  const doc = useAnnotationsStore.getState()
  doc.pushHistory()
  covers.forEach(c => doc.addAnnotation(c))
  return covers.length
}
