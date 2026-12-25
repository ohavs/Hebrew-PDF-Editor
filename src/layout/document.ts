import type { ReadLine } from '../read/order'
import { readLine, wayOfPage, type Way } from '../read/order'
import { groupIntoLines } from '../utils/textEdit'
import type { Letters } from './drawn'
import { takeNotes, type Note } from './notes'
import type { CanvasOf } from './scanned'
import { placed, takeBars, takeTurned } from './turned'
import { inside, ruledGrids } from './tables'
import { addLetters, layoutOf, partsOf, type Block, type PageLayout, type Parts, type Section, type Table } from './page'
import { glue, SOFT, parasOf, gaugeOf, plainText, type Para, type Room } from './text'

/** What is said again at the top or at the bottom of the pages. `count`: a number in it is the number of the page. */
export interface Repeated { paras: Para[]; room: Room; count: Array<'page' | 'pages'>; /** The number of the first page, where pages are counted */ starts?: number; /** The pages that have it */ on: Set<number>; /** How far its text is from the edge of the page */ from: number }
/** Text that goes on from page to page in the same columns. */
export interface Flow { /** There is only a picture of a page in it so far */ bare?: boolean; width: number; height: number; way: Way; columns: number; rooms: Room[]; items: Array<{ block: Block; page: number; column: number; /** Where it has less than the rest of its page */ room?: Room; /** It begins where it does because the page or the column before it was ended on purpose */ start?: 'page' | 'column'; /** Where it ends, when that is not where it begins */ end?: { page: number; column: number } }>; /** From the edge of the page to the text, on its own pages */ margin?: { top: number; bottom: number } }
export interface Written { notes: Note[]; /** Its pages have their margins turned, one yes and one no */ mirrored: boolean; letters: Map<string, Letters>; way: Way; flows: Flow[]; pages: PageLayout[]; top?: Repeated; foot?: Repeated; /** Where the pages on the left have others */ evenTop?: Repeated; evenFoot?: Repeated; /** What only the first page has under it */ firstFoot?: Repeated; /** The size and the font of most of it */ size: number; font: string; serif: boolean; /** From the edge of the page to the text */ margin: { top: number; bottom: number }; both: boolean; /** Its lines were made to hold another word by narrowing their spaces, as Word does since 2013 */ squeezed: boolean }

const same = (s: string) => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()
/** Whether a line of one page is that of another: the same words, and numbers that are the same or count the pages. */
const alike = (a: string, b: string, pages: number) => { const x = a.match(/\d+/g) ?? [], y = b.match(/\d+/g) ?? []; return same(a) === same(b) && x.every((n, i) => n === y[i] || +y[i] - +n === pages) }
const near = (a: number, b: number, d: number) => Math.abs(a - b) <= d

/** Lines that most pages have in the same place, taken out of all of them. */
function repeated(file: Parts[], at: 'top' | 'foot', which = file.map((_, i) => i), once = false): Repeated | undefined {
  const pages = which.map(i => file[i])
  if (pages.length < 2 && !once) return
  const edge = (p: Parts, l: ReadLine) => at === 'top' ? l.rect.y + l.rect.height / 2 : p.height - l.rect.y - l.rect.height / 2
  const all = pages.map(p => groupIntoLines(p.runs, 40).map(l => readLine(l, wayOfPage(p.runs))).filter(l => edge(p, l) < p.height * 0.11))
  // The first row of a table that goes on down the page is not above the page
  pages.forEach((p, i) => {
    const grids = ruledGrids(p.drawn, { width: p.width, height: p.height }).map(g => ({ x: g.xs[0], y: g.ys[0], width: g.xs[g.xs.length - 1] - g.xs[0], height: g.ys[g.ys.length - 1] - g.ys[0] })).filter(g => at === 'top' ? g.y + g.height > p.height * 0.16 : g.y < p.height * 0.84)
    all[i] = all[i].filter(l => !grids.some(g => inside(l.rect, g)))
  })
  // What stands far from the text, almost at the edge of the page
  const alone = () => { const own = all[0].filter(l => edge(pages[0], l) < pages[0].height * 0.075).map(l => l.rect), rest = pages[0].runs.filter(r => !own.some(b => inside(r, b, 0.5))); return own.length && rest.length && Math.min(...rest.map(r => Math.min(...own.map(b => Math.max(b.y - r.y - r.height, r.y - b.y - b.height))))) > 14 ? all[0].filter(l => own.includes(l.rect)) : [] }
  const keptOf = (most: ReadLine[], at_: number) => most.filter(l => all.filter((o, i) => o.some(k => alike(l.text, k.text, which[i] - which[at_]) && near(edge(pages[i], k), edge(pages[i], l), 4))).length >= Math.max(2, pages.length * 0.6))
  // The first page often has more there than the others, or something else
  const kept = once ? alone() : all.slice(0, 12).map(keptOf).reduce((a, b) => b.length > a.length ? b : a, [] as ReadLine[])
  if (!kept.length) return
  const n = all.findIndex(o => o.includes(kept[0])), page = pages[n], way = wayOfPage(page.runs), texts = kept.map(l => same(l.text)), rows = kept.map(l => edge(page, l))
  // Which of its numbers counts the pages
  let starts: number | undefined
  const count: Repeated['count'] = [], numbers = all.map(o => kept.flatMap(l => (o.find(k => same(k.text) === same(l.text))?.text.match(/\d+/g) ?? []).map(Number)))
  const first = numbers.findIndex(l => l.length)
  numbers[first]?.forEach((v, k) => { const own = numbers.map((l, i) => [l[k], i]).filter(([a]) => a !== undefined); if (own.length > 1 && own.every(([a, i]) => a - which[i] === v - which[first]) && v - which[first] >= 0 && starts === undefined) { count[k] = 'page'; starts = v - which[first] } else if (v === file.length && count.includes('page')) count[k] = 'pages' })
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
  const on = new Set<number>()
  pages.forEach((p, i) => { const gone = all[i].filter(l => texts.some((t, k) => t === same(l.text) && near(edge(p, l), rows[k], 4))).map(l => l.rect); if (gone.length) on.add(which[i]); p.runs = p.runs.filter(r => !gone.some(b => inside(r, b, 0.5))) })
  return { paras, room, count, starts, on, from: at === 'top' ? Math.min(...paras.map(p => p.first - p.bits[0].look.size * (p.bits[0].look.natural - p.bits[0].look.drop))) : page.height - Math.max(...paras.map(p => p.last + p.bits[0].look.size * p.bits[0].look.drop)) }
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
  return near(a.size, b.size, 0.6) && (a.font === b.font || last.bits.some(x => first.bits.some(y => x.look.font === y.look.font))) && first.lead < a.size * 0.8 && !(dark(first) && !dark(last)) && !(dark(last) && last.rows < 2) && first.align !== 'center' && (first.align === last.align || first.rows === 1 || last.rows === 1)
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

/** How far each page is to be moved, where every other page has its margins turned. */
function mirrored(pages: PageLayout[], starts: number): number[] | null {
  if (pages.length < 4) return null
  const odd = (n: number) => (n + starts) % 2 === 1, own = [true, false].map(o => pages.filter((p, n) => odd(n) === o && p.sections.length && near(p.width, pages[0].width, 2)).map(p => p.room.seen ?? p.room))
  if (own.some(o => o.length < 2)) return null
  const mid = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1], [a, b] = own.map(o => ({ x0: mid(o.map(r => r.x0)), x1: mid(o.map(r => r.x1)) })), by = a.x0 - b.x0
  if (Math.abs(by) < 3 || !near(a.x1 - a.x0, b.x1 - b.x0, 2.5) || !near(pages[0].width - a.x1, b.x0, 6) || own.some((o, i) => o.filter(r => near(r.x0, [a, b][i].x0, 2)).length < o.length * 0.6)) return null
  return pages.map((_, n) => odd(n) ? 0 : by)
}
/** All that is on a page, to a side. */
function move(p: Parts, by: number) {
  p.moved = by
  for (const r of p.runs) r.x += by
  for (const a of p.drawn.aslant) a.rect.x += by
  for (const b of [...p.drawn.across, ...p.drawn.down, ...p.drawn.inks, ...p.drawn.hidden, ...p.drawn.unseen]) { b.x0 += by; b.x1 += by }
  p.drawn.fills = p.drawn.fills.map(f => ({ ...f, rect: { ...f.rect, x: f.rect.x + by } }))
  p.drawn.art = p.drawn.art.map(a => ({ ...a, x: a.x + by }))
}

/** A hyphen at the end of a line may be of the word itself. The rest of the file tells. */
function settleHyphens(flows: Flow[]) {
  const all: Para[] = flows.flatMap(f => f.items.flatMap(({ block: b }) => b.kind === 'para' ? [b] : b.kind === 'table' ? b.cells.flatMap(c => c.blocks) : []))
  if (!all.some(p => p.bits.some(b => b.text.includes(SOFT)))) return
  const words = new Set(all.flatMap(p => p.bits.map(b => b.text).join('').toLowerCase().match(/[\p{L}\-]+/gu) ?? []))
  for (const p of all) for (const b of p.bits) b.text = b.text.replace(/(\p{L}+)\u00ad(\p{L}+)/gu, (whole, x: string, y: string) => { const [i, j] = [x.toLowerCase(), y.toLowerCase()]; return !words.has(i + j) && (words.has(`${i}-${j}`) || i.length > 3 && j.length > 3 && words.has(i) && words.has(j)) ? `${x}-${y}` : whole })
}

/** The whole of a file, as it was written. */
export async function writtenIn(pdfDoc: any, OPS: Record<string, number>, each?: (n: number) => void, canvasOf?: CanvasOf): Promise<Written> {
  const parts: Parts[] = []
  for (let n = 0; n < pdfDoc.numPages; n++) { each?.(n); parts.push(await partsOf(pdfDoc, n, OPS, 0, false, canvasOf)) }
  const both = (at: 'top' | 'foot') => {
    const one = repeated(parts, at)
    if (one || parts.length < 4) return [one]
    // Books have another at each side
    const [a, b] = [0, 1].map(k => repeated(parts, at, parts.map((_, i) => i).filter(i => i % 2 === k))), starts = a?.starts ?? b?.starts ?? 1
    return starts % 2 ? [a, b] : [b, a]
  }
  const [top, evenTop] = both('top'), [foot, evenFoot] = both('foot')
  const firstFoot = parts.length && ![foot, evenFoot].some(r => r?.on.has(0)) ? repeated(parts, 'foot', [0], true) : undefined
  let pages = parts.map(p => layoutOf(p))
  // Pages of a book have the wider margin once at one side and once at the other. The left ones are moved to stand as the right ones do
  const shifts = mirrored(pages, top?.starts ?? foot?.starts ?? evenTop?.starts ?? evenFoot?.starts ?? 1)
  if (shifts) { parts.forEach((p, n) => { if (shifts[n]) move(p, shifts[n]) }); pages = parts.map(p => layoutOf(p)) }
  const full = pages.filter(p => p.habits.both).length
  // One page tells of the others whether their lines are all as long
  if (full && full < pages.length && full * 2 >= pages.length - 1) pages = parts.map(p => layoutOf(p, { both: true }))
  pages.forEach((p, n) => { takeTurned(p, parts[n]); takeBars(p) })
  // A line at the foot that is not that of the other pages keeps its place all the same
  if (pages.length > 1) for (const p of pages) {
    const s = p.sections[p.sections.length - 1], c = s?.columns.length === 1 && !s.bare ? s.columns[0] : null
    if (!c || c.blocks.length + p.sections.length < 3) continue
    const last = c.blocks[c.blocks.length - 1], before = c.blocks[c.blocks.length - 2] ?? p.sections[p.sections.length - 2]?.columns.flatMap(k => k.blocks.slice(-1)).sort((a, b) => b.rect.y + b.rect.height - a.rect.y - a.rect.height)[0]
    if (last?.kind !== 'para' || !before || last.rows > 1 || last.rect.y < p.height * 0.9 || last.rect.y - before.rect.y - before.rect.height < last.size * 1.5) continue
    c.blocks.pop()
    if (!c.blocks.length) p.sections.pop()
    p.backs.push(placed([last], c.room))
  }
  // The notes of each page
  const sizes = new Map<number, number>()
  for (const p of parts) for (const r of p.runs) { const s = Math.round((p.looks[r.look ?? 0]?.size ?? 10) * 2) / 2; sizes.set(s, (sizes.get(s) ?? 0) + r.str.length) }
  const main = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11, notes = pages.flatMap((p, n) => takeNotes(p, n, main))
  pages.forEach((p, n) => p.sections.forEach(s => s.columns.forEach(c => c.blocks.forEach(b => { if (b.kind === 'table') for (const k of b.cells) for (const o of k.pictures ?? []) { o.page = n; if (shifts?.[n]) o.shift = shifts[n] } }))))
  if (shifts) pages.forEach((p, n) => p.sections.forEach(s => s.columns.forEach(c => c.blocks.forEach(b => { if (shifts[n] && b.kind !== 'para') b.shift = shifts[n] })))) 
  if (shifts) pages.forEach((p, n) => { for (const b of p.backs) if (shifts[n]) b.shift = shifts[n] })
  const way: Way = pages.filter(p => p.way === 'rtl').length * 2 >= pages.length ? 'rtl' : 'ltr', flows: Flow[] = [], filled = pages.filter(p => p.sections.length)
  const ends = (s: Section[], f: (b: Block) => number) => s.flatMap(x => x.bare ? [] : x.columns.flatMap(c => c.blocks.map(f))), head = (b: Block) => b.kind === 'para' ? b.first - b.bits[0].look.size * 0.95 : b.rect.y, tail = (b: Block) => b.kind === 'para' ? b.last + b.bits[0].look.size * b.bits[0].look.drop : b.rect.y + b.rect.height
  const margin = { top: Math.min(140, ...filled.map(p => Math.min(...ends(p.sections, head)))), bottom: Math.min(140, ...filled.map(p => p.height - Math.max(p.notes?.low ?? 0, ...ends(p.sections, tail)))) }
  pages.forEach((p, n) => {
    let backs = p.backs
    p.sections.forEach((s, k) => {
      let flow = flows[flows.length - 1]
      const fits = flow && flow.columns === s.columns.length && near(flow.width, p.width, 2) && near(flow.height, p.height, 2) && (s.columns.length === 1 || !k && s.columns.every((c, i) => near(c.room.x0, flow.rooms[i].x0, 12) && near(c.room.x1, flow.rooms[i].x1, 12)))
      if (!fits) flows.push(flow = { width: p.width, height: p.height, way: p.way, columns: s.columns.length, rooms: s.columns.map(c => ({ ...c.room })), items: [], bare: s.bare })
      else if (flow.bare) { flow.rooms = s.columns.map(c => ({ ...c.room })); flow.bare = s.bare }
      else if (!s.bare) flow.rooms.forEach((r, i) => { r.x0 = Math.min(r.x0, s.columns[i].room.x0); r.x1 = Math.max(r.x1, s.columns[i].room.x1); r.most = Math.min(r.most ?? Infinity, s.columns[i].room.most ?? Infinity) })
      s.columns.forEach((c, i) => {
        const before = fits || i ? flow.items[flow.items.length - 1] : undefined
        c.blocks.forEach((block, j) => {
          if (!j && before && before.block.kind === 'table' && block.kind === 'table' && goesOn(before.block, block)) { before.end = { page: n, column: i }; return }
          if (!j && before && joins(before.block, block)) {
            const a = before.block as Para, b = block as Para
            glue(a.bits[a.bits.length - 1], b.bits[0].text)
            for (const x of b.bits) { const l = a.bits[a.bits.length - 1]; if (!l.note && !x.note && JSON.stringify(l.look) === JSON.stringify(x.look)) l.text += x.text; else a.bits.push(x) }
            Object.assign(a, { rows: a.rows + b.rows, pitch: a.pitch || b.pitch, last: b.last, full: b.full })
            before.end = { page: n, column: i }
            return
          }
          let start: 'page' | 'column' | undefined
          if (!j && before && (s.bare || before.block.kind === 'picture' && before.block.beside === 'page')) start = 'page'
          else if (!j && before && (i || !k)) {
            // Where there was room for it on the page before, that one was ended on purpose
            const was = pages[before.end?.page ?? before.page], limit = i ? Math.max(...ends([s], tail)) : Math.min(was.height - margin.bottom, was.notes ? was.notes.top - 8 : Infinity), used = before.block.kind === 'table' ? before.block.tail ?? tail(before.block) : tail(before.block), need = block.kind === 'para' ? (block.pitch || block.size * 1.3) * Math.min(2, block.rows) + (block.heading ? block.size * 2 : 0) : block.kind === 'table' ? (block.ys[1] - block.ys[0]) : block.rect.height
            // Columns with something under them, and the last of all, come out as long as each other, unless they are told where to end
            if (limit - used > need + 14 || i && (k < p.sections.length - 1 || n === pages.length - 1)) start = i ? 'column' : 'page'
          }
          // What is behind the text of a page hangs on the first that begins on it
          for (const b of backs) { flow.items.push({ block: b, page: n, column: i, start }); start = undefined }
          backs = []
          flow.items.push({ block, page: n, column: i, start, ...c.beside ? { room: c.room } : {} })
        })
      })
    })
  })
  // The widest that all of the pages allow
  for (const f of flows) for (const [i, r] of f.rooms.entries()) if (r.most && r.x1 - r.x0 > r.most - 0.2) {
    // Only where all that is written still has its room. Where it does not, each paragraph says where its lines end
    if (f.items.some(({ block: b, column }) => column === i && b.kind !== 'picture' && (f.way === 'rtl' ? r.x1 - b.rect.x : b.rect.x + b.rect.width - r.x0) > r.most! - 0.3)) continue
    if (f.way === 'rtl') r.x0 = r.x1 - r.most + 0.3; else r.x1 = r.x0 + r.most - 0.3 }
  // Each part of the file has the margins of its own pages. Parts that go on on the same page share the lower one
  const tops = pages.map(p => p.sections.length ? Math.min(...ends(p.sections, head)) : Infinity), lows = pages.map(p => p.sections.length ? p.height - Math.max(p.notes?.low ?? 0, ...ends(p.sections, tail)) : Infinity)
  let seen = -1, kin: Flow[] = [], low = Infinity
  for (const f of flows) {
    const on = [...new Set(f.items.flatMap(i => i.end ? [i.page, i.end.page] : [i.page]))], own = on.filter(n => n > seen)
    if (!on.includes(seen)) { kin = []; low = Infinity }
    kin.push(f)
    low = Math.min(140, low, ...on.map(n => lows[n]))
    f.margin = { top: own.length ? Math.min(140, ...own.map(n => tops[n])) : kin[kin.length - 2]?.margin?.top ?? margin.top, bottom: low }
    // Nothing begins over the end of a head: Word would push it down
    const head_ = [top, evenTop].flatMap(r => r && on.some(n => r.on.has(n)) ? r.paras.map(p => p.last + p.size * 0.35) : [])
    if (head_.length && own.length) f.margin.top = Math.max(f.margin.top, Math.min(140, Math.max(...head_)))
    for (const k of kin) k.margin!.bottom = low
    seen = Math.max(seen, ...on)
  }
  const { size, font, serif } = headings(flows), sum = (f: (p: Parts) => number) => parts.reduce((n, p) => n + f(p), 0)
  const letters = new Map<string, Letters>()
  for (const p of parts) for (const [font, own] of p.letters ?? []) addLetters(letters, font, own)
  settleHyphens(flows)
  return { notes, mirrored: !!shifts, letters, way, flows, pages, top, foot, evenTop, evenFoot, firstFoot, size, font, serif, margin, both: pages.some(p => p.habits.both), squeezed: sum(p => p.drawn.narrow) > Math.max(2, sum(p => p.drawn.spaces) * 0.01) }
}
