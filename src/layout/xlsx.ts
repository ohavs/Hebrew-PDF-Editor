import { strToU8, zipSync } from 'fflate'
import type { Written } from './document'
import { familyOf, plainFont } from './fonts'
import type { Table, TableCell } from './page'
import type { Edge } from './tables'
import { plainText, type Bit, type Look, type Para } from './text'
import { orderOf, valueOf, type Order } from './values'

const safe = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** A1, B1 … Z1, AA1 */
const nameOf = (col: number): string => (col > 25 ? nameOf(Math.floor(col / 26) - 1) : '') + String.fromCharCode(65 + col % 26)
const colour = (c: string) => `FF${/^#[0-9a-f]{6}$/i.test(c) ? c.slice(1).toUpperCase() : '000000'}`

interface Style { look: Look; across: 'left' | 'center' | 'right' | 'justify'; up: 'top' | 'center' | 'bottom'; wrap: boolean; rtl: boolean; turned?: 'up' | 'down'; /** In steps of Excel's */ indent?: number; fill?: string; top?: Edge; bottom?: Edge; left?: Edge; right?: Edge; format?: string }
interface Cell { col: number; style: number; bits?: Bit[]; n?: number }
interface Row { cells: Cell[]; /** In points, where it is not left to Excel */ high?: number }
interface Sheet { from: number; to: number; rtl: boolean; rows: Row[]; wide: number[]; merged: string[]; frozen?: number }

/** The kinds of cells there are. Excel keeps each part of them in a list of its own. */
function stylesOf(has: (family: string) => boolean) {
  const lists = { fonts: [] as string[], fills: ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], borders: ['<border><left/><right/><top/><bottom/><diagonal/></border>'], formats: [] as string[], kinds: [] as string[] }
  const at = (list: string[], s: string) => { const i = list.indexOf(s); return i < 0 ? list.push(s) - 1 : i }
  const face = (l: Look) => { const f = familyOf(l.font, l.serif); return has(f) ? f : plainFont(l.serif) }
  const font = (l: Look, name = 'name') => `${l.bold ? '<b/>' : ''}${l.italic ? '<i/>' : ''}${l.strike ? '<strike/>' : ''}${l.under ? '<u/>' : ''}${l.rise ? `<vertAlign val="${l.rise === 'up' ? 'superscript' : 'subscript'}"/>` : ''}<sz val="${l.size}"/><color rgb="${colour(l.color)}"/><${name} val="${safe(face(l))}"/>`
  const edge = (side: string, e?: Edge) => e ? `<${side} style="${e.thick > 2.2 ? 'thick' : e.thick > 1.15 ? 'medium' : 'thin'}"><color rgb="${colour(e.color)}"/></${side}>` : `<${side}/>`
  return {
    lists, font,
    of(s: Style): number {
      const f = at(lists.fonts, `<font>${font(s.look)}</font>`), fill = s.fill ? at(lists.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${colour(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0
      const border = at(lists.borders, `<border>${edge('left', s.left)}${edge('right', s.right)}${edge('top', s.top)}${edge('bottom', s.bottom)}<diagonal/></border>`), format = s.format ? 164 + at(lists.formats, s.format) : 0
      return at(lists.kinds, `<xf numFmtId="${format}" fontId="${f}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${s.across}" vertical="${s.up}"${s.turned ? ` textRotation="${s.turned === 'up' ? 90 : 180}"` : ''}${s.wrap ? ' wrapText="1"' : ''}${s.indent && (s.across === 'left' || s.across === 'right') ? ` indent="${s.indent}"` : ''} readingOrder="${s.rtl ? 2 : 1}"/></xf>`)
    },
  }
}

const acrossOf = (p: Para): Style['across'] => p.align === 'center' ? 'center' : p.align === 'both' ? p.way === 'rtl' ? 'right' : 'left' : (p.align === 'start') === (p.way === 'rtl') ? 'right' : 'left'
const marked = (p: Para): Bit[] => p.mark ? p.whole ?? [{ text: `${p.mark.text} `, look: p.mark.look }, ...p.bits] : p.bits
/** Most of what is written in it */
const lookOf = (bits: Bit[]) => bits.reduce((a, b) => b.text.trim().length > a.text.trim().length ? b : a).look
/** How wide a text is, about: what a cell has to hold */
const roomOf = (text: string, size: number, bold = false) => [...text].reduce((n, c) => n + (/[\s.,:;'"!|()\-/\\iljIוזיןl]/.test(c) ? 0.33 : /[\u0590-\u05ff]/.test(c) ? 0.55 : /[A-Z@%WMm₪]/.test(c) ? 0.74 : 0.56), 0) * size * (bold ? 1.08 : 1)

/** A page of Excel for each page, and one for a table with all the pages it goes over. Tables are cells, and so are numbers and dates; what is written between them stands between them. */
export function xlsxOf(doc: Written, has: (family: string) => boolean): { bytes: Uint8Array; sheets: number } {
  const styles = stylesOf(has), sheets: Sheet[] = [], texts = doc.flows.flatMap(f => f.items.flatMap(({ block: b }) => b.kind === 'table' ? b.cells.map(c => c.blocks.map(p => plainText(p.bits)).join(' ')) : b.kind === 'para' ? plainText(b.bits).split(/[\s\t]+/) : [])), order = orderOf(texts, doc.way === 'rtl')
  const body: Look = { ...(doc.flows.flatMap(f => f.items.flatMap(i => i.block.kind === 'para' ? i.block.bits : i.block.kind === 'table' ? i.block.cells.flatMap(c => c.blocks.flatMap(b => b.bits)) : [])).find(b => b.look.size === doc.size)?.look ?? { font: '', serif: false, size: 11, bold: false, italic: false, under: false, color: '#000000', natural: 1.2, drop: 0.2 }), bold: false, italic: false, under: false, strike: undefined, rise: undefined, shade: undefined, color: '#000000' }
  styles.of({ look: body, across: 'left', up: 'bottom', wrap: false, rtl: false })

  // What goes on which sheet
  interface Page { from: number; to: number; items: Array<Para | Table>; notes: Para[] }
  const pages: Page[] = [], pageFor = (n: number) => { const last = pages[pages.length - 1]; if (last && n <= last.to) return last; const p: Page = { from: n, to: n, items: [], notes: [] }; pages.push(p); return p }
  for (const f of doc.flows) for (const { block, page, end } of f.items) {
    if (block.kind === 'picture' && !block.said) continue
    const p = pageFor(page)
    if (block.kind === 'picture') { p.items.push(...block.said!.blocks); continue }
    p.items.push(block)
    if (end && end.page > p.to) p.to = end.page
  }
  // What stands beside the text of a page, and has a place of its own there
  doc.pages.forEach((l, n) => { const own = l.backs.flatMap(b => b.said?.blocks ?? []); if (own.length) (pages.find(p => p.from <= n && p.to >= n) ?? pageFor(n)).items.push(...own) })
  for (const n of doc.notes) pages.find(p => p.from <= n.page && p.to >= n.page)?.notes.push(...n.paras.map((p, i) => i ? p : { ...p, bits: [{ text: `${n.mark} `, look: { ...p.bits[0].look, rise: undefined } }, ...p.bits] }))
  // What is on every page is said once: over all, or under all
  const words = (r: Written['top']) => (r?.paras ?? []).filter(p => /\p{L}/u.test(plainText(p.bits).replace(/עמוד|דף|מתוך|\bpage\b|\bof\b/giu, '')))
  pages[0]?.items.unshift(...words(doc.top))
  pages[pages.length - 1]?.items.push(...words(doc.foot), ...words(doc.firstFoot))

  for (const page of pages) {
    const tables = page.items.filter((b): b is Table => b.kind === 'table'), large = [...tables].sort((a, b) => b.cells.length - a.cells.length)[0], way = large && large.cells.length > 1 ? large.way : page.items.filter(b => b.way === 'rtl').length * 2 >= page.items.length ? 'rtl' : 'ltr'
    const sheet: Sheet = { from: page.from, to: page.to, rtl: way === 'rtl', rows: [], wide: [], merged: [] }, across = Math.max(1, ...tables.filter(t => t.cells.length > 1).map(t => t.xs.length - 1))
    sheets.push(sheet)
    const wide = (col: number, points: number) => { sheet.wide[col] = Math.max(sheet.wide[col] ?? 0, points) }
    // The tables first: what is written between them has the room they make
    for (const t of tables) if (t.cells.length > 1) for (let c = 0; c < t.xs.length - 1; c++) wide(sheet.rtl ? t.xs.length - 2 - c : c, t.xs[c + 1] - t.xs[c])
    if (!sheet.wide.length && !page.items.some(b => b.kind === 'para' && b.tabs.length)) wide(0, Math.min(480, Math.max(80, ...page.items.map(b => b.rect.width))))
    const push = (row: Row) => { sheet.rows.push(row); return sheet.rows.length }
    const apart = () => { const last = sheet.rows[sheet.rows.length - 1]; if (last?.cells.length) push({ cells: [] }) }
    /** The cell that a text goes into: a number is a number */
    const cellOf = (col: number, bits: Bit[], style: Omit<Style, 'look'>, kind: { order: Order; times: boolean; plain: boolean }): Cell => {
      const look = lookOf(bits), text = bits.map(b => b.text).join('').trim(), value = text.includes('\n') || kind.plain && /^\d+$/.test(text) || bits.some(b => b.look.rise) ? null : valueOf(text, kind.order, kind.times)
      if (!value) return { col, bits, style: styles.of({ ...style, look }) }
      // A number that has no room is shown as ####
      wide(col, roomOf(text, look.size, look.bold) + 8)
      return { col, n: value.n, style: styles.of({ ...style, look, format: value.format }) }
    }
    const whole = () => { let sum = 0; for (let c = 0; c < across; c++) sum += sheet.wide[c] ?? 60; return sum }

    const para = (p: Para, fill?: string, edges: Partial<Record<'top' | 'bottom' | 'left' | 'right', Edge>> = {}) => {
      const bits = marked(p), text = plainText(bits), look = lookOf(bits), side = acrossOf(p), room = whole(), long = roomOf(text, look.size, look.bold), lines = Math.ceil(long / (room * 0.96)), base = { up: 'center' as const, rtl: p.way === 'rtl', fill, ...edges }
      const start = side === (sheet.rtl ? 'right' : 'left')
      // One line runs on over the empty cells beside it. More of them, or one in the middle, take all the room there is
      if (!fill && start && (p.rows === 1 || !tables.length && lines < 2)) { push({ cells: [cellOf(0, bits, { ...base, across: side, wrap: false }, { order, times: false, plain: true })] }); return }
      const cell = cellOf(0, bits, { ...base, across: side, wrap: true }, { order, times: false, plain: true }), row = push({ cells: Array.from({ length: across }, (_, col) => col ? { col, style: cell.style } : cell), high: Math.min(409, Math.max(1, lines) * look.size * 1.35 + (fill ? 8 : 2)) })
      if (across > 1) sheet.merged.push(`A${row}:${nameOf(across - 1)}${row}`)
    }
    /** Lines with gaps in them, one after the other: each piece in the column that others under it are in */
    const tabbed = (own: Para[]) => {
      const pieces = own.map(p => { const out: Array<{ at: number; bits: Bit[] }> = [{ at: p.indent + p.lead, bits: [] }]; let k = 0; for (const b of marked(p)) if (b.text === '\t') out.push({ at: p.tabs[k++] ?? out[out.length - 1].at + 60, bits: [] }); else out[out.length - 1].bits.push(b); return out.filter(o => o.bits.some(b => b.text.trim())) })
      const stops: number[] = []
      for (const at of pieces.flat().map(o => o.at).sort((a, b) => a - b)) if (!stops.length || at - stops[stops.length - 1] > 14) stops.push(at)
      own.forEach((p, i) => push({ cells: pieces[i].map(o => ({ ...o, col: stops.findLastIndex(s => s <= o.at + 0.1) })).filter((o, k, all) => !k || all[k - 1].col !== o.col).map(o => cellOf(o.col, o.bits, { across: p.way === 'rtl' ? 'right' : 'left', up: 'center', wrap: false, rtl: p.way === 'rtl' }, { order, times: true, plain: false })) }))
      if (!tables.length) stops.forEach((s, i) => { if (stops[i + 1]) wide(i, stops[i + 1] - s) })
    }

    const table = (t: Table) => {
      const C = t.xs.length - 1, first = sheet.rows.length, colOf = (c: TableCell) => sheet.rtl ? C - c.col - c.cols : c.col, textOf = (c: TableCell) => c.blocks.map(b => plainText(marked(b))).join(' ')
      // In a column of names that are numbers, none is a sum: a zero before one of them tells
      const plain = Array.from({ length: C }, (_, col) => t.cells.some(c => c.col === col && c.cols === 1 && /^0\d+$/.test(textOf(c)))), times = Array.from({ length: C }, (_, col) => t.cells.filter(c => c.col === col && /^\d{1,3}:[0-5]\d$/.test(textOf(c))).length > 1)
      // Text that had just enough room there may not have it here. Excel makes a row higher for what goes on in another line
      const tight = (c: TableCell) => !c.turned && c.blocks.some(b => / /.test(plainText(b.bits).trim()) && roomOf(plainText(marked(b)), b.size, lookOf(b.bits).bold) > (t.xs[c.col + c.cols] - t.xs[c.col]) * 0.9 - 4)
      const rows: Row[] = t.ys.slice(1).map(() => ({ cells: [] })), empty: Look = body
      for (const c of t.cells) {
        const col = colOf(c), p = c.blocks[0], bits = c.blocks.flatMap((b, i) => i ? [{ text: '\n', look: b.bits[0].look }, ...marked(b)] : marked(b)).map(b => b.text === '\t' ? { ...b, text: ' ' } : b), said = c.turned?.blocks.flatMap(b => b.bits) ?? [], full = bits.length ? bits : said
        const lines = c.blocks.reduce((n, b) => n + b.rows, 0), base: Omit<Style, 'look'> = { ...p && p.align === 'start' && p.indent > 3 ? { indent: Math.min(15, Math.round(p.indent / 6.75) || 1) } : {}, across: p ? acrossOf(p) : c.turned ? 'center' : t.way === 'rtl' ? 'right' : 'left', up: c.stand, wrap: lines > 1 || tight(c), rtl: (p?.way ?? t.way) === 'rtl', fill: c.fill, top: c.top, bottom: c.bottom, left: c.left, right: c.right, ...!bits.length && c.turned && c.turned.way !== 'flat' ? { turned: c.turned.way } : {} }
        const cell: Cell = full.some(b => b.text.trim()) ? cellOf(col, full, base, { order, times: times[c.col], plain: plain[c.col] }) : { col, style: styles.of({ ...base, look: empty }) }, blank = styles.of({ ...base, look: empty })
        for (let r = c.row; r < c.row + c.rows; r++) for (let k = col; k < col + c.cols; k++) rows[r]?.cells.push(r === c.row && k === col ? cell : { col: k, style: blank })
        if (c.rows > 1 || c.cols > 1) sheet.merged.push(`${nameOf(col)}${first + c.row + 1}:${nameOf(col + c.cols - 1)}${first + c.row + c.rows}`)
      }
      // Excel fits a row to its text by itself, but not where cells are one, or where the text lies on its side
      rows.forEach((row, r) => {
        row.cells.sort((a, b) => a.col - b.col)
        const own = t.cells.filter(c => c.row === r && c.rows === 1), high = t.ys[r + 1] - t.ys[r], many = (c: TableCell) => c.blocks.reduce((n, b) => n + b.rows, 0) > 1 || tight(c), need = Math.max(0, ...own.map(c => c.blocks.reduce((n, b) => n + b.rows * b.size * 1.3, 0)))
        if (own.some(c => c.turned || c.cols > 1 && many(c)) || !own.some(many) && high > need) row.high = Math.min(409, Math.max(high, need))
      })
      sheet.rows.push(...rows)
      if (rows.length > 15 && (t.again || t.cells.filter(c => c.row === 0 && c.blocks.length).every(c => c.fill || c.blocks[0].bits[0].look.bold)) && first < 12 && !sheet.frozen) sheet.frozen = first + 1
    }

    for (let i = 0; i < page.items.length; i++) {
      const b = page.items[i]
      if (b.kind === 'table' && b.cells.length > 1) { apart(); table(b); if (i < page.items.length - 1) push({ cells: [] }) }
      else if (b.kind === 'table') for (const p of b.cells[0]?.blocks ?? []) para(p, b.cells[0].fill)
      else if (marked(b).some(k => k.text === '\t')) { const own = [b]; for (let n = page.items[i + 1]; n?.kind === 'para' && marked(n).some(k => k.text === '\t'); n = page.items[i + 1]) { own.push(n); i++ } tabbed(own) }
      else para(b)
    }
    if (page.notes.length) { apart(); page.notes.forEach(p => para(p)) }
  }

  const cellXml = (c: Cell, r: number) => {
    const at = `<c r="${nameOf(c.col)}${r}" s="${c.style}"`
    if (c.n !== undefined) return `${at}><v>${c.n}</v></c>`
    const bits = (c.bits ?? []).filter(b => b.text).reduce((all, b) => { const last = all[all.length - 1]; if (last && styles.font(last.look) === styles.font(b.look)) last.text += b.text; else all.push({ text: b.text.replace(/\t/g, ' '), look: b.look }); return all }, [] as Bit[])
    if (bits.length) { bits[0].text = bits[0].text.trimStart(); bits[bits.length - 1].text = bits[bits.length - 1].text.trimEnd() }
    if (!bits.some(b => b.text)) return `${at}/>`
    return `${at} t="inlineStr"><is>${bits.length === 1 ? `<t xml:space="preserve">${safe(bits[0].text)}</t>` : bits.filter(b => b.text).map(b => `<r><rPr>${styles.font(b.look, 'rFont')}</rPr><t xml:space="preserve">${safe(b.text)}</t></r>`).join('')}</is></c>`
  }
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PACK = 'http://schemas.openxmlformats.org/package/2006', HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const sheetXml = (s: Sheet, n: number) => {
    const last = Math.max(0, s.wide.length - 1, ...s.rows.flatMap(r => r.cells.map(c => c.col))), page = doc.pages[s.from]
    return `${HEAD}<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView${s.rtl ? ' rightToLeft="1"' : ''}${n ? '' : ' tabSelected="1"'} workbookViewId="0">${s.frozen ? `<pane ySplit="${s.frozen}" topLeftCell="A${s.frozen + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${s.wide.length ? `<cols>${Array.from({ length: s.wide.length }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(120, Math.max(2, ((s.wide[i] ?? 48) * 1.04 * 4 / 3 + 5) / 7)).toFixed(2)}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${s.rows.map((r, i) => r.cells.length ? `<row r="${i + 1}"${r.high ? ` ht="${r.high.toFixed(1)}" customHeight="1"` : ''}>${r.cells.map(c => cellXml(c, i + 1)).join('')}</row>` : '').join('')}</sheetData>${s.merged.length ? `<mergeCells count="${s.merged.length}">${s.merged.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${page && page.width > page.height ? 'landscape' : 'portrait'}" fitToHeight="0"/><ignoredErrors><ignoredError sqref="A1:${nameOf(last)}${Math.max(1, s.rows.length)}" numberStoredAsText="1"/></ignoredErrors></worksheet>`
  }
  const names = sheets.map(s => s.from === s.to ? `עמוד ${s.from + 1}` : `עמודים ${s.from + 1}-${s.to + 1}`), { lists } = styles, bodies = sheets.map(sheetXml)
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${PACK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<Relationships xmlns="${PACK}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${names.map((name, i) => `<sheet name="${safe(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACK}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdStyles" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${NS}">${lists.formats.length ? `<numFmts count="${lists.formats.length}">${lists.formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${safe(f)}"/>`).join('')}</numFmts>` : ''}<fonts count="${lists.fonts.length}">${lists.fonts.join('')}</fonts><fills count="${lists.fills.length}">${lists.fills.join('')}</fills><borders count="${lists.borders.length}">${lists.borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${lists.kinds.length}">${lists.kinds.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  }
  return { sheets: sheets.length, bytes: zipSync(Object.fromEntries([...Object.entries(files).map(([k, v]) => [k, strToU8(HEAD + v)] as const), ...bodies.map((b, i) => [`xl/worksheets/sheet${i + 1}.xml`, strToU8(b)] as const)])) }
}
