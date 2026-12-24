import { wayOfPage } from '../read/order'
import type { Rect } from '../store/types'
import type { Drawn } from './drawn'
import { clusters, linesOf, type PageLayout, type Parts, type Picture } from './page'
import { inside } from './tables'
import { gaugeOf, habitsOf, parasOf, rowsIn, type Para, type Room } from './text'

/** Text that stands at a place of its own on the page. Where it is on its side, read from the bottom up or from the top down, its paragraphs are where they would be if the page was turned to read them. */
export interface Said { way: 'up' | 'down' | 'flat'; blocks: Para[]; room: Rect }

const unite = (all: Rect[]): Rect => { const x = Math.min(...all.map(r => r.x)), y = Math.min(...all.map(r => r.y)); return { x, y, width: Math.max(...all.map(r => r.x + r.width)) - x, height: Math.max(...all.map(r => r.y + r.height)) - y } }
/** More than this on a page, each at its own place, is what is written in a drawing. */
const MANY = 30

/** What is written sideways and aslant on a page, put into its cells and at its places. */
export function takeTurned(page: PageLayout, parts: Parts) {
  const { width: W, height: H, moved = 0 } = parts, { aslant } = parts.drawn
  if (!aslant.length || parts.bare) return
  const blocks = page.sections.flatMap(s => s.columns.flatMap(c => c.blocks)), cells = blocks.flatMap(b => b.kind === 'table' ? b.cells : [])
  const shown = [...blocks.filter(b => b.kind === 'picture' && b.beside !== 'back'), ...cells.flatMap(c => c.pictures ?? [])].map(p => p.rect), out: Picture[] = []
  const flat = (way: 'up' | 'down', r: Rect): Rect => way === 'up' ? { x: H - r.y - r.height, y: r.x - moved, width: r.height, height: r.width } : { x: r.y, y: W - r.x + moved - r.width, width: r.height, height: r.width }
  const back = (way: 'up' | 'down', r: Rect): Rect => way === 'up' ? { x: r.y + moved, y: H - r.x - r.width, width: r.height, height: r.width } : { x: W - r.y - r.height + moved, y: r.x, width: r.height, height: r.width }
  for (const way of ['up', 'down'] as const) {
    const side = parts.sides?.[way]
    if (!side) continue
    const reads = wayOfPage(side.runs), gauge = gaugeOf(side.runs), lines = linesOf(side.runs, reads, 1).filter(l => !shown.some(s => inside(back(way, l.rect), s, 0))), left = new Set(lines)
    const write = (own: typeof lines, box: Rect) => { const room = { x0: box.x, x1: box.x + box.width }; return parasOf(own, room, { ...habitsOf(rowsIn(own, reads), room, reads), both: false }, side.looks, gauge) }
    for (const c of cells) {
      const own = c.blocks.length ? [] : lines.filter(l => left.has(l) && inside(back(way, l.rect), c.rect, 0))
      if (!own.length) continue
      const room = flat(way, c.rect), paras = write(own, room)
      for (const b of paras) if (b.rows === 1 && !b.mark) { const l = b.rect.x - room.x, r = room.x + room.width - b.rect.x - b.rect.width; b.indent = b.lead = 0; b.align = Math.abs(l - r) < 4 ? 'center' : (l < r) === (b.way === 'ltr') ? 'start' : 'end' }
      c.turned = { way, blocks: paras, room }
      own.forEach(l => left.delete(l))
    }
    const rest = [...left], h = rest.length ? rest.map(l => l.rect.height).sort((a, b) => a - b)[rest.length >> 1] : 0
    for (const at of clusters(rest.map(l => l.rect), h * 0.35)) {
      const own = at.map(i => rest[i]), box = unite(own.map(l => l.rect)), paras = write(own, box), more = Math.max(6, box.width * 0.04), middle = paras.every(p => p.align === 'center')
      // A little longer than its lines, at the side they end at
      const room = { ...box, x: middle ? box.x - more / 2 : reads === 'rtl' ? box.x - more : box.x, width: box.width + more }
      out.push({ kind: 'picture', rect: back(way, room), align: 'start', beside: 'block', said: { way, blocks: paras, room } })
    }
  }
  const tilted = aslant.filter(a => (!a.way || out.length > MANY && parts.sides?.[a.way]) && !shown.some(s => inside(a.rect, s, 0)))
  if (out.length > MANY) out.length = 0
  if (tilted.length) { const all = unite(tilted.map(a => a.rect)), x = Math.max(0, all.x - 2), y = Math.max(0, all.y - 2); page.backs.push({ kind: 'picture', rect: { x: x + moved, y, width: Math.min(W, all.x + all.width + 2) - x, height: Math.min(H, all.y + all.height + 2) - y }, align: 'start', beside: 'back', only: tilted.map(a => a.op) }) }
  page.backs.push(...out)
}

/** Text that keeps its place on the page, whatever is written before it. */
export const placed = (blocks: Para[], room: Room): Picture => {
  const y = Math.min(...blocks.map(b => b.first - b.size)), low = Math.max(...blocks.map(b => b.last + b.size * 0.4)), box = { x: room.x0, y, width: room.x1 - room.x0, height: low - y + Math.max(...blocks.map(b => b.size)) * (blocks.length > 1 ? 1.5 : 0.6) }
  return { kind: 'picture', rect: box, align: 'start', beside: 'block', said: { way: 'flat', blocks, room: box } }
}

/** A narrow column beside the text of a page is not where the text goes on, so it does not flow with it. */
export function takeBars(page: PageLayout) {
  for (const s of page.sections) {
    if (s.columns.length !== 2) continue
    const [a, b] = [...s.columns].sort((x, z) => x.room.x1 - x.room.x0 - z.room.x1 + z.room.x0)
    if (a.room.x1 - a.room.x0 > (b.room.x1 - b.room.x0) * 0.42 || !b.blocks.length || a.blocks.some(k => k.kind === 'table')) continue
    const paras = a.blocks.flatMap(k => k.kind === 'para' ? [k] : [])
    // Pictures between them part them
    let own: Para[] = []
    const out: Picture[] = [], end = () => { if (own.length) out.push(placed(own, a.room)); own = [] }
    for (const k of a.blocks) if (k.kind === 'para') own.push(k); else if (k.kind === 'picture') { end(); k.beside = 'block'; out.push(k) }
    end()
    if (!paras.length && !out.length) continue
    page.backs.push(...out)
    s.columns = [{ ...b, beside: true }]
  }
}

/** Whether nearly all that is written on a page is on its side: it is a page that lies, and nobody said so. */
export const lying = ({ flat, aslant }: Drawn): 'up' | 'down' | null => {
  const count = (way: 'up' | 'down') => aslant.reduce((n, a) => a.way === way ? n + a.letters : n, 0)
  return (['up', 'down'] as const).find(w => count(w) > 60 && count(w) > flat * 4) ?? null
}
