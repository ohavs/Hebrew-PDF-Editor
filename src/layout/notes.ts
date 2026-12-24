import type { Block, PageLayout } from './page'
import type { Bit, Para, Room } from './text'

/** A note at the bottom of a page, tied to its mark in the text. */
export interface Note { mark: string; paras: Para[]; room: Room; page: number }

const MARK = /^(\d{1,3}|[*†‡§]{1,3})$/
const markOf = (b: Bit | undefined) => b?.look.rise === 'up' && MARK.test(b.text.trim()) ? b.text.trim() : null
const parasIn = (b: Block): Para[] => b.kind === 'para' ? [b] : b.kind === 'table' ? b.cells.flatMap(c => c.blocks) : []

/** Small text at the end of a page that begins with a raised mark, which the text over it has too, is its notes. They go out of the page, and hang on their marks. */
export function takeNotes(p: PageLayout, page: number, size: number): Note[] {
  const found: Array<{ blocks: Block[]; from: number; notes: Note[] }> = []
  for (const s of p.sections.slice(-1)) for (const { blocks, room } of s.columns) {
    let from = blocks.length
    while (from && blocks[from - 1].kind === 'para' && (blocks[from - 1] as Para).size < size - 0.6 && !(blocks[from - 1] as Para).heading) from--
    while (from < blocks.length && markOf((blocks[from] as Para).bits[0]) === null) from++
    if (from === blocks.length) continue
    const notes: Note[] = []
    for (const b of blocks.slice(from) as Para[]) { const mark = markOf(b.bits[0]); if (mark !== null) notes.push({ mark, paras: [b], room, page }); else notes[notes.length - 1].paras.push(b) }
    // The line over them comes with them
    const over = blocks[from - 1]
    if (over?.kind === 'para' && /^_+$/.test(over.bits.map(b => b.text).join('').trim())) from--
    else if (over?.kind === 'para' && over.under) over.under = undefined
    found.push({ blocks, from, notes })
  }
  const notes = found.flatMap(f => f.notes)
  if (!notes.length) return []
  const own = new Set<Para>(notes.flatMap(n => n.paras)), text = p.sections.flatMap(s => s.columns.flatMap(c => c.blocks.flatMap(parasIn))).filter(b => !own.has(b)), refs = notes.map(n => { for (const b of text) { const k = b.bits.findIndex(x => markOf(x) === n.mark && !x.note); if (k >= 0) return { bits: b.bits, k } } return null })
  if (refs.some(r => !r)) return []
  const tops = notes.map(n => n.paras[0].rect.y), low = Math.max(...notes.flatMap(n => n.paras.map(b => b.rect.y + b.rect.height)))
  notes.forEach((n, i) => {
    const { bits, k } = refs[i]!, bit = bits[k], after = /\s$/.test(bit.text) || undefined, first = n.paras[0]
    bits[k] = { text: n.mark, look: bit.look, note: n }
    if (after) { if (bits[k + 1] && !bits[k + 1].note) bits[k + 1].text = ' ' + bits[k + 1].text.trimStart(); else bits.splice(k + 1, 0, { text: ' ', look: { ...bit.look, rise: undefined } }) }
    first.bits = first.bits.slice(1)
    if (first.bits[0]) first.bits[0].text = ' ' + first.bits[0].text.trimStart()
  })
  for (const f of found) f.blocks.splice(f.from)
  p.notes = { top: Math.min(...tops), low }
  return notes
}

/** Whether Word can count them by itself, from which number, and whether it begins again on every page. */
export function countNotes(notes: Note[]): { start: number; each: boolean } | null {
  const n = notes.map(o => /^\d+$/.test(o.mark) ? +o.mark : NaN)
  if (!n.length || n.some(isNaN)) return null
  if (n.every((v, i) => v === n[0] + i)) return { start: n[0], each: false }
  return n.every((v, i) => v === (i && notes[i].page === notes[i - 1].page ? n[i - 1] + 1 : 1)) ? { start: 1, each: true } : null
}
