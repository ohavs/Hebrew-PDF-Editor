import type { ReadLine } from '../read/order'
import { readLine, wayOfPage, type Way } from '../read/order'
import { groupIntoLines } from '../utils/textEdit'
import { inside, ruledGrids } from './tables'
import { layoutOf, partsOf, type Block, type PageLayout, type Parts, type Section, type Table } from './page'
import { parasOf, gaugeOf, plainText, type Para, type Room } from './text'

/** What is said again at the top or at the bottom of the pages. `count`: a number in it is the number of the page. */
export interface Repeated { paras: Para[]; room: Room; count: Array<'page' | 'pages'>; /** How far its text is from the edge of the page */ from: number }
/** Text that goes on from page to page in the same columns. */
export interface Flow { width: number; height: number; way: Way; columns: number; rooms: Room[]; items: Array<{ block: Block; page: number; column: number; /** It begins where it does because the page or the column before it was ended on purpose */ start?: 'page' | 'column'; /** Where it ends, when that is not where it begins */ end?: { page: number; column: number } }> }
export interface Written { way: Way; flows: Flow[]; pages: PageLayout[]; top?: Repeated; foot?: Repeated; /** The size and the font of most of it */ size: number; font: string; serif: boolean; /** From the edge of the page to the text */ margin: { top: number; bottom: number }; both: boolean; /** Its lines were made to hold another word by narrowing their spaces, as Word does since 2013 */ squeezed: boolean }

const same = (s: string) => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()
/** Whether a line of one page is that of another: the same words, and numbers that are the same or count the pages. */
const alike = (a: string, b: string, pages: number) => { const x = a.match(/\d+/g) ?? [], y = b.match(/\d+/g) ?? []; return same(a) === same(b) && x.every((n, i) => n === y[i] || +y[i] - +n === pages) }
const near = (a: number, b: number, d: number) => Math.abs(a - b) <= d

/** Lines that most pages have in the same place, taken out of all of them. */
function repeated(pages: Parts[], at: 'top' | 'foot'): Repeated | undefined {
  if (pages.length < 2) return
  const edge = (p: Parts, l: ReadLine) => at === 'top' ? l.rect.y + l.rect.height / 2 : p.height - l.rect.y - l.rect.height / 2
  const all = pages.map(p => groupIntoLines(p.runs, 40).map(l => readLine(l, wayOfPage(p.runs))).filter(l => edge(p, l) < p.height * 0.11))
  // The first row of a table that goes on down the page is not above the page
  pages.forEach((p, i) => {
    const grids = ruledGrids(p.drawn, { width: p.width, height: p.height }).map(g => ({ x: g.xs[0], y: g.ys[0], width: g.xs[g.xs.length - 1] - g.xs[0], height: g.ys[g.ys.length - 1] - g.ys[0] })).filter(g => at === 'top' ? g.y + g.height > p.height * 0.16 : g.y < p.height * 0.84)
    all[i] = all[i].filter(l => !grids.some(g => inside(l.rect, g)))
  })
  const most = all.reduce((a, b) => b.length > a.length ? b : a, [] as ReadLine[]), at_ = all.indexOf(most)
  const kept = most.filter(l => all.filter((o, i) => o.some(k => alike(l.text, k.text, i - at_) && near(edge(pages[i], k), edge(pages[i], l), 4))).length >= Math.max(2, pages.length * 0.6))
  if (!kept.length) return
  const n = all.findIndex(o => o.includes(kept[0])), page = pages[n], way = wayOfPage(page.runs), texts = kept.map(l => same(l.text)), rows = kept.map(l => edge(page, l))
  // Which of its numbers counts the pages
  const count: Repeated['count'] = [], numbers = all.map(o => kept.flatMap(l => (o.find(k => same(k.text) === same(l.text))?.text.match(/\d+/g) ?? []).map(Number)))
  const first = numbers.findIndex(l => l.length)
  numbers[first]?.forEach((v, k) => { const own = numbers.map((l, i) => [l[k], i]).filter(([a]) => a !== undefined); if (own.length > 1 && own.every(([a, i]) => a - i === v - first) && v - first === 1) count[k] = 'page'; else if (v === pages.length && count.includes('page')) count[k] = 'pages' })
  const box = kept.map(l => l.rect), runs = page.runs.filter(r => box.some(b => inside(r, b, 0.5))), whole = page.runs, room = { x0: Math.min(...whole.map(r => r.x)), x1: Math.max(...whole.map(r => r.x + r.width)) }
  const lines = groupIntoLines(runs).map(l => readLine(l, way)), paras = parasOf(lines, room, { pitch: 1.2, both: false, way }, page.looks, gaugeOf(runs))
  // A line that goes with them is theirs
  const near_ = (p: Parts, y: number) => at === 'top' ? y < p.height * 0.13 : y > p.height * 0.87, line = page.drawn.across.find(b => near_(page, b.y0) && b.x1 - b.x0 > page.width * 0.4 && !page.drawn.down.some(d => d.y0 < b.y0 + 3 && d.y1 > b.y0 - 3))
  if (line && paras.length && pages.filter(p => p.drawn.across.some(b => near(b.y0, line.y0, 4) && near(b.x0, line.x0, 4))).length >= pages.length * 0.6) {
    const y = (line.y0 + line.y1) / 2, first = paras[0], last = paras[paras.length - 1], edge = { thick: line.thick, color: line.color }
    if (y > last.last - 1) last.under = { edge, gap: Math.max(0, y - last.last - last.size * 0.22) }
    else if (y < first.first - first.size * 0.6) first.over = { edge, gap: Math.max(0, first.first - first.size * 0.8 - y) }
    for (const p of pages) p.drawn.across = p.drawn.across.filter(b => !(near(b.y0, line.y0, 4) && near(b.x0, line.x0, 4)))
  }
  pages.forEach((p, i) => { const gone = all[i].filter(l => texts.some((t, k) => t === same(l.text) && near(edge(p, l), rows[k], 4))).map(l => l.rect); p.runs = p.runs.filter(r => !gone.some(b => inside(r, b, 0.5))) })
  return { paras, room, count, from: at === 'top' ? Math.min(...paras.map(p => p.first - p.bits[0].look.size * (p.bits[0].look.natural - p.bits[0].look.drop))) : page.height - Math.max(...paras.map(p => p.last + p.bits[0].look.size * p.bits[0].look.drop)) }
}

/** Sizes and weights that stand out are headings, by how much they do. */
function headings(flows: Flow[]): { size: number; font: string; serif: boolean } {
  const paras = flows.flatMap(f => f.items.flatMap(i => i.block.kind === 'para' ? [i.block] : [])), sizes = new Map<number, number>(), fonts = new Map<string, { n: number; serif: boolean }>()
  const count = (p: Para) => { for (const b of p.bits) { const s = Math.round(b.look.size * 2) / 2, f = fonts.get(b.look.font); sizes.set(s, (sizes.get(s) ?? 0) + b.text.length); fonts.set(b.look.font, { n: (f?.n ?? 0) + b.text.length, serif: b.look.serif }) } }
  paras.forEach(count)
  if (!paras.length) for (const f of flows) for (const i of f.items) if (i.block.kind === 'table') for (const c of i.block.cells) c.blocks.forEach(count)
  const size = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11, font = [...fonts].sort((a, b) => b[1].n - a[1].n)[0]
  const found: Array<{ p: Para; rank: number }> = []
  paras.forEach((p, i) => {
    const text = plainText(p.bits), main = p.bits.reduce((a, b) => b.text.length > a.text.length ? b : a).look, dark = p.bits.every(b => b.look.bold || !b.text.trim()), next = paras[i + 1]
    if (p.mark || p.tabs.length || text.length > 120 || p.rows > 2 || !/\p{L}{2}/u.test(text)) return
    const big = main.size >= size * 1.12 + 0.2, plain = next && next.bits.some(b => !b.look.bold) && plainText(next.bits).length > 20
    if (big || (dark && plain && main.size >= size - 0.3 && !/[.,;:]$/.test(text))) found.push({ p, rank: main.size + (dark ? 0.6 : 0) })
  })
  const ranks: number[] = []
  for (const r of found.map(f => f.rank).sort((a, b) => b - a)) if (!ranks.length || ranks[ranks.length - 1] - r > 0.8) ranks.push(r)
  for (const f of found) f.p.heading = Math.min(4, ranks.findIndex(r => r - f.rank <= 0.8) + 1)
  return { size, font: font?.[0] ?? '', serif: !!font?.[1].serif }
}

/** A paragraph that was cut by the end of a page or of a column, whole again. */
function joins(last: Block | undefined, first: Block | undefined): boolean {
  if (last?.kind !== 'para' || first?.kind !== 'para' || !last.full || first.mark || last.tabs.length || first.tabs.length || last.way !== first.way) return false
  const a = last.bits[last.bits.length - 1].look, b = first.bits[0].look, dark = (p: Para) => p.bits.every(b => b.look.bold)
  return near(a.size, b.size, 0.6) && first.lead < a.size * 0.8 && !(dark(first) && !dark(last)) && !(dark(last) && last.rows < 2) && first.align !== 'center' && (first.align === last.align || first.rows === 1 || last.rows === 1)
}

/** A table that went on to the next page, whole again. A first row that is said again there is one row. */
function goesOn(a: Table, b: Table): boolean {
  if (a.way !== b.way || a.xs.length !== b.xs.length || a.xs.some((x, i) => !near(x, b.xs[i], 2.5))) return false
  const said = (t: Table) => t.cells.filter(c => c.row === 0).sort((x, y) => x.col - y.col).map(c => `${c.col}:${c.cols}:${c.rows}:${c.blocks.map(p => plainText(p.bits)).join(' ')}`).join('|')
  const again = /[^\d:|]/.test(said(a)) && said(a) === said(b) && !a.cells.some(c => c.row === 0 && c.rows > 1) ? 1 : 0, rows = a.ys.length - 1, down = a.ys[rows] - b.ys[again]
  for (const c of b.cells) {
    if (c.row < again) continue
    a.cells.push({ ...c, row: c.row - again + rows, rect: { ...c.rect, y: c.rect.y + down }, blocks: c.blocks.map(p => ({ ...p, first: p.first + down, last: p.last + down, rect: { ...p.rect, y: p.rect.y + down } })) })
  }
  a.ys.push(...b.ys.slice(again + 1).map(y => y + down))
  a.tail = b.rect.y + b.rect.height
  if (again) a.again = true
  return true
}

/** The whole of a file, as it was written. */
export async function writtenIn(pdfDoc: any, OPS: Record<string, number>, each?: (n: number) => void, given?: (n: number) => Promise<Parts | null>): Promise<Written> {
  const parts: Parts[] = []
  for (let n = 0; n < pdfDoc.numPages; n++) { each?.(n); parts.push(await given?.(n) ?? await partsOf(pdfDoc, n, OPS)) }
  const top = repeated(parts, 'top'), foot = repeated(parts, 'foot')
  let pages = parts.map(p => layoutOf(p))
  const full = pages.filter(p => p.habits.both).length
  // One page tells of the others whether their lines are all as long
  if (full && full < pages.length && full * 2 >= pages.length - 1) pages = parts.map(p => layoutOf(p, { both: true }))
  const way: Way = pages.filter(p => p.way === 'rtl').length * 2 >= pages.length ? 'rtl' : 'ltr', flows: Flow[] = [], filled = pages.filter(p => p.sections.length)
  const ends = (s: Section[], f: (b: Block) => number) => s.flatMap(x => x.columns.flatMap(c => c.blocks.map(f))), head = (b: Block) => b.kind === 'para' ? b.first - b.bits[0].look.size * 0.95 : b.rect.y, tail = (b: Block) => b.kind === 'para' ? b.last + b.bits[0].look.size * b.bits[0].look.drop : b.rect.y + b.rect.height
  const margin = { top: Math.min(140, ...filled.map(p => Math.min(...ends(p.sections, head)))), bottom: Math.min(140, ...filled.map(p => p.height - Math.max(...ends(p.sections, tail)))) }
  pages.forEach((p, n) => {
    p.sections.forEach((s, k) => {
      let flow = flows[flows.length - 1]
      const fits = flow && flow.columns === s.columns.length && near(flow.width, p.width, 2) && near(flow.height, p.height, 2) && (s.columns.length === 1 || !k && s.columns.every((c, i) => near(c.room.x0, flow.rooms[i].x0, 12) && near(c.room.x1, flow.rooms[i].x1, 12)))
      if (!fits) flows.push(flow = { width: p.width, height: p.height, way: p.way, columns: s.columns.length, rooms: s.columns.map(c => ({ ...c.room })), items: [] })
      else flow.rooms.forEach((r, i) => { r.x0 = Math.min(r.x0, s.columns[i].room.x0); r.x1 = Math.max(r.x1, s.columns[i].room.x1); r.most = Math.min(r.most ?? Infinity, s.columns[i].room.most ?? Infinity) })
      s.columns.forEach((c, i) => {
        const before = fits || i ? flow.items[flow.items.length - 1] : undefined
        c.blocks.forEach((block, j) => {
          if (!j && before && before.block.kind === 'table' && block.kind === 'table' && goesOn(before.block, block)) { before.end = { page: n, column: i }; return }
          if (!j && before && joins(before.block, block)) {
            const a = before.block as Para, b = block as Para, end = a.bits[a.bits.length - 1]
            if (!/[^\s][-־]$/.test(end.text)) end.text += ' '
            for (const x of b.bits) { const l = a.bits[a.bits.length - 1]; if (JSON.stringify(l.look) === JSON.stringify(x.look)) l.text += x.text; else a.bits.push(x) }
            Object.assign(a, { rows: a.rows + b.rows, pitch: a.pitch || b.pitch, last: b.last, full: b.full })
            before.end = { page: n, column: i }
            return
          }
          let start: 'page' | 'column' | undefined
          if (!j && before && (i || !k)) {
            // Where there was room for it on the page before, that one was ended on purpose
            const was = pages[before.end?.page ?? before.page], limit = i ? Math.max(...ends([s], tail)) : was.height - margin.bottom, used = before.block.kind === 'table' ? before.block.tail ?? tail(before.block) : tail(before.block), need = block.kind === 'para' ? (block.pitch || block.size * 1.3) * Math.min(2, block.rows) + (block.heading ? block.size * 2 : 0) : block.kind === 'table' ? (block.ys[1] - block.ys[0]) : block.rect.height
            if (limit - used > need + 14) start = i ? 'column' : 'page'
          }
          flow.items.push({ block, page: n, column: i, start })
        })
      })
    })
  })
  // The widest that all of the pages allow
  for (const f of flows) for (const r of f.rooms) if (r.most && r.x1 - r.x0 > r.most - 0.2) { if (f.way === 'rtl') r.x0 = r.x1 - r.most + 0.3; else r.x1 = r.x0 + r.most - 0.3 }
  const { size, font, serif } = headings(flows), sum = (f: (p: Parts) => number) => parts.reduce((n, p) => n + f(p), 0)
  return { way, flows, pages, top, foot, size, font, serif, margin, both: pages.some(p => p.habits.both), squeezed: sum(p => p.drawn.narrow) > Math.max(2, sum(p => p.drawn.spaces) * 0.01) }
}
