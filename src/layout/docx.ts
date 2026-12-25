import { strToU8, zipSync } from 'fflate'
import type { Written, Flow, Repeated } from './document'
import type { Letters } from './drawn'
import { familyOf, isHome, plainFont } from './fonts'
import { countNotes } from './notes'
import type { Block, Picture, Table, TableCell } from './page'
import { SOFT, type Bit, type Look, type Para, type Room } from './text'
import type { Edge } from './tables'
import type { Said } from './turned'
import { widthsOf } from './widths'

/** A picture as it goes into the file. */
export interface Shot { bytes: Uint8Array; type: 'png' | 'jpeg' }

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
// eslint-disable-next-line no-control-regex
const safe = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** The largest sheet that Word knows. Whatever is on a larger one is made smaller with it. */
const SHEET = 1584
let scale = 1
const twips = (pt: number) => Math.round(pt * 20 * scale), emu = (pt: number) => Math.round(pt * 12700 * scale)
const colorOf = (c: string) => /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1).toUpperCase() : '000000'
/** Nearly black is black: that is what was meant, and it changes with the theme of the reader. */
const dark = (c: string) => { const n = parseInt(colorOf(c), 16); return (n >> 16) < 0x24 && ((n >> 8) & 255) < 0x24 && (n & 255) < 0x24 }

/** The stretches of a text that Word has to be told are Hebrew, and those that are not. */
export function stretches(text: string, way: 'rtl' | 'ltr'): Array<{ text: string; rtl: boolean }> {
  const out: Array<{ text: string; rtl: boolean }> = []
  // A word with English letters in it, and what joins two of them, goes the English way
  const parts = text.match(/[^\s\t]+|\s+/g) ?? [], kind = parts.map(p => /[א-ת]/.test(p) ? 'rtl' : /[A-Za-zÀ-ɏЀ-ӿ]/.test(p) ? 'ltr' : null)
  parts.forEach((p, i) => {
    let k = kind[i]
    if (!k) { let a: string | null = null, b: string | null = null; for (let j = i - 1; j >= 0 && !(a = kind[j]); j--); for (let j = i + 1; j < parts.length && !(b = kind[j]); j++); k = a && a === b ? a as 'rtl' | 'ltr' : way }
    // The signs at the ends of an English word in a Hebrew line belong to the line
    if (k === 'ltr' && way === 'rtl' && kind[i]) {
      const m = /^([("'\[]*)(.*?)([)\]"'.,:;!?]*)$/.exec(p)!, next = kind.slice(i + 1).find(Boolean), before = kind.slice(0, i).reverse().find(Boolean)
      for (const [t, r] of [[m[1], before !== 'ltr'], [m[2], false], [m[3], next !== 'ltr']] as Array<[string, boolean]>) if (t) add(t, r)
      return
    }
    add(p, k === 'rtl')
  })
  function add(t: string, rtl: boolean) { const last = out[out.length - 1]; if (last && last.rtl === rtl) last.text += t; else out.push({ text: t, rtl }) }
  return out
}

interface Kit { doc: Written; body: Look; shots: Map<Block, Shot>; media: Array<{ name: string; bytes: Uint8Array }>; lists: string[]; nums: string[]; list: Map<Para, { id: number }>; font: string; ids: number; /** Whether a typeface will be there when the file is opened */ has: (family: string) => boolean; fits: Map<string, Fit>; /** How Word counts the notes, where it can */ counted: ReturnType<typeof countNotes> }
/** A typeface to write in, and how much wider or narrower its letters should be to take the room the others did */
interface Fit { font: string; wide: number; more: number }

const WIDE = /mono(?!type)|courier|consol|typewriter|cmtt|sftt|monl|menlo|fira ?code|letter ?gothic/i
/** A typeface that will not be there is written in one that will, as wide as it was. */
function fitOf(l: Look, kit: Kit, hebrew: boolean): Fit {
  const key = `${l.font}/${l.bold}/${l.serif}/${hebrew}`, known = kit.fits.get(key)
  if (known) return known
  let family = familyOf(l.font, l.serif), fit: Fit = { font: family, wide: 100, more: 0 }
  if (!kit.has(family)) {
    family = WIDE.test(l.font) ? 'Courier New' : plainFont(l.serif)
    const other = widthsOf(family, l.bold), own: Letters | undefined = kit.doc.letters.get(l.font)
    let was = 0, is = 0, n = 0
    for (const [c, o] of own ?? []) { const w = other?.get(c); if (w && o.wide > 0 && (/[֐-׿]/.test(c) === hebrew || c === ' ')) { was += o.wide * o.n; is += w * o.n; n += o.n } }
    const by = n > 15 ? was / is : 1, wide = Math.min(125, Math.max(80, Math.round(by * 100)))
    fit = { font: family, wide, more: n > 15 ? (was - is * wide / 100) / n / 1000 : 0 }
  }
  kit.fits.set(key, fit)
  return fit
}
function runProps(l: Look, kit: Kit, rtl: boolean, heading = false): string {
  const { font, wide, more } = fitOf(l, kit, rtl), size = Math.max(2, Math.round(l.size * 2 * scale)), apart = Math.round(more * l.size * 20 * scale)
  return `<w:rPr>${font !== kit.font ? `<w:rFonts w:ascii="${safe(font)}" w:hAnsi="${safe(font)}" w:cs="${safe(font)}" w:eastAsia="${safe(font)}"/>` : ''}${l.bold ? '<w:b/><w:bCs/>' : heading ? '<w:b w:val="0"/><w:bCs w:val="0"/>' : ''}${l.italic ? '<w:i/><w:iCs/>' : ''}${l.strike ? '<w:strike/>' : ''}${dark(l.color) ? '' : `<w:color w:val="${colorOf(l.color)}"/>`}${apart ? `<w:spacing w:val="${apart}"/>` : ''}${wide !== 100 ? `<w:w w:val="${wide}"/>` : ''}${size !== Math.round(kit.doc.size * 2) || heading ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : ''}${l.under ? '<w:u w:val="single"/>' : ''}${l.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${colorOf(l.shade)}"/>` : ''}${l.rise ? `<w:vertAlign w:val="${l.rise === 'up' ? 'superscript' : 'subscript'}"/>` : ''}${rtl ? '<w:rtl/>' : ''}</w:rPr>`
}
function runsOf(all: Bit[], way: 'rtl' | 'ltr', kit: Kit, heading = false): string {
  // A line under a word, or a colour behind it, ends with the word and not with the space after it
  const bits = all.map(b => ({ ...b })), lined = (l: Look) => `${l.under} ${l.strike ?? false} ${l.shade ?? ''}`
  bits.forEach((b, i) => { const next = bits[i + 1]; if (next && !b.note && !next.note && /\S $/.test(b.text) && next.text !== '\t' && (b.look.under || b.look.strike || b.look.shade) && lined(b.look) !== lined(next.look)) { b.text = b.text.slice(0, -1); next.text = ' ' + next.text } })
  const whole = bits.map(b => b.text).join('')
  let at = 0
  // What a stretch is goes by the whole line, and how it looks by the bit
  const marks: Array<{ to: number; rtl: boolean }> = []
  for (const s of stretches(whole, way)) { at += s.text.length; marks.push({ to: at, rtl: s.rtl }) }
  let out = '', from = 0, k = 0
  for (const b of bits) {
    let i = 0
    if (b.note) {
      out += `<w:r>${runProps(b.look, kit, way === 'rtl', heading)}<w:footnoteReference${kit.counted ? '' : ' w:customMarkFollows="1"'} w:id="${kit.doc.notes.indexOf(b.note) + 1}"/>${kit.counted ? '' : `<w:t>${safe(b.text)}</w:t>`}</w:r>`
      from += b.text.length
      continue
    }
    while (i < b.text.length) {
      while (k < marks.length - 1 && from + i >= marks[k].to) k++
      const to = Math.min(b.text.length, (marks[k]?.to ?? Infinity) - from), text = b.text.slice(i, Math.max(i + 1, to)), rtl = marks[k]?.rtl ?? way === 'rtl'
      out += text.split('\t').map(t => t ? `<w:r>${runProps(b.look, kit, rtl, heading)}<w:t xml:space="preserve">${safe(t).split(SOFT).join('</w:t><w:softHyphen/><w:t xml:space="preserve">')}</w:t></w:r>` : '').join(`<w:r>${runProps(b.look, kit, rtl, heading)}<w:tab/></w:r>`)
      i += text.length
    }
    from += b.text.length
  }
  return out
}

/** How high a line is, and what of that is under its letters. */
const lineOf = (p: Para, usual: number, cell = false) => { const l = p.bits.reduce((a, b) => b.look.size > a.look.size ? b : a).look, natural = l.natural * l.size; return { high: p.pitch || (cell ? natural : Math.max(natural, usual * l.size)), natural, under: l.drop * l.size } }

interface Shape { before: number; after?: number; room: Room; flow: Room; start?: 'page' | 'column'; usual: number; cell?: boolean; /** The most a line can take, where its row has no more */ fit?: number; section?: string; /** What comes after it is on another page */ parted?: boolean; /** Pictures that hang on it */ hung?: Array<{ picture: Picture; down: number | 'page' }> }
function paraXml(p: Para, s: Shape, kit: Kit): string {
  const { high: own, natural } = lineOf(p, s.usual, s.cell), high = Math.min(own, s.fit ?? own), rtl = p.way === 'rtl', list = kit.list.get(p)
  // The room of this page may begin and end elsewhere than that of the whole file
  const from = rtl ? s.flow.x1 - s.room.x1 : s.room.x0 - s.flow.x0, all = s.flow.x1 - s.flow.x0, indent = p.indent + (from > 1 ? from : 0), centred = p.align === 'center'
  // Where another word would go into one of its lines, the line ends before it
  let to = rtl ? s.room.x0 - s.flow.x0 : s.flow.x1 - s.room.x1
  const edge = from > 1 ? from : 0, long = edge + (rtl ? s.room.x1 - p.rect.x : p.rect.x + p.rect.width - s.room.x0)
  if (p.most !== undefined && !s.cell && all - to > edge + p.most - 0.2 && p.most + edge > long) to = all - (long + p.most + edge) / 2
  const ind: string[] = []
  if (list) ind.push(`w:left="${twips(indent)}"`, `w:hanging="${twips(Math.max(0, p.indent - p.mark!.at))}"`)
  else { if (indent > 0.8) ind.push(`w:left="${twips(indent)}"`); if (p.lead > 0.8) ind.push(`w:firstLine="${twips(p.lead)}"`); else if (p.lead < -0.8) ind.push(`w:hanging="${twips(-p.lead)}"`) }
  if (to > (s.cell || p.most ? 0.8 : 3)) ind.push(`w:right="${twips(to)}"`)
  const tight = high < natural * 0.985 || s.fit !== undefined, jc = { start: '', center: 'center', end: 'right', both: 'both' }[p.align]
  const props = [
    p.heading ? `<w:pStyle w:val="Heading${p.heading}"/>${s.parted ? '<w:keepNext w:val="0"/>' : ''}` : '', s.start === 'page' ? '<w:pageBreakBefore/>' : '', list ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${list.id}"/></w:numPr>` : '', p.tabs.length ? `<w:tabs>${p.tabs.map(t => `<w:tab w:val="left" w:pos="${twips(t)}"/>`).join('')}</w:tabs>` : '', p.over || p.under ? `<w:pBdr>${p.over ? side('top', p.over.edge).replace('w:space="0"', `w:space="${Math.min(31, Math.round(p.over.gap))}"`) : ''}${p.under ? side('bottom', p.under.edge).replace('w:space="0"', `w:space="${Math.min(31, Math.round(p.under.gap))}"`) : ''}</w:pBdr>` : '', rtl ? '<w:bidi/>' : '',
    `<w:spacing w:before="${twips(Math.max(0, s.before))}" w:after="${twips(Math.max(0, s.after ?? 0))}" w:line="${twips(high)}" w:lineRule="${tight ? 'exact' : 'atLeast'}"/>`, ind.length ? `<w:ind ${ind.join(' ')}/>` : '', jc ? `<w:jc w:val="${jc}"/>` : '', s.section ?? '',
  ].join('')
  void centred
  return `<w:p><w:pPr>${props}</w:pPr>${s.start === 'column' ? '<w:r><w:br w:type="column"/></w:r>' : ''}${(s.hung ?? []).map(h => pictureRun(h.picture, kit, h.down)).join('')}${runsOf(p.bits, p.way, kit, !!p.heading)}</w:p>`
}

/** Text on its side, in a room of its own that is turned with it. */
function saidXml({ blocks, room }: Said, kit: Kit): string {
  const own = { x0: room.x, x1: room.x + room.width }
  let at = room.y
  return blocks.map(b => {
    const l = lineOf(b, 1.2, true), before = b.first - (l.high - l.under) - at
    at = b.last + l.under
    return paraXml(b, { before, room: own, flow: own, usual: 1.2, cell: true }, kit)
  }).join('') || '<w:p/>'
}

/** A picture in the line, or one that hangs so far under the beginning of its paragraph with the text around it, or stands at its place on the page. */
function pictureRun(p: Picture, kit: Kit, down?: number | 'page'): string {
  if (p.said) {
    const id = kit.ids += 1, cx = emu(p.rect.width), cy = emu(p.rect.height)
    return `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${1000 + id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(p.rect.x - (p.shift ?? 0))}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(p.rect.y)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:wrapNone/><wp:docPr id="${1000 + id}" name="Text ${id}"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent>${saidXml(p.said, kit)}</w:txbxContent></wps:txbx><wps:bodyPr rot="0" vert="${{ up: 'vert270', down: 'vert', flat: 'horz' }[p.said.way]}" wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r>`
  }
  const shot = kit.shots.get(p)
  if (!shot) return ''
  const n = kit.media.length + 1, name = `image${n}.${shot.type === 'png' ? 'png' : 'jpeg'}`, cx = emu(p.rect.width), cy = emu(p.rect.height)
  kit.media.push({ name, bytes: shot.bytes })
  const open = down === undefined ? `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>`
    : `<wp:anchor distT="0" distB="0" distL="${emu(p.clear ? Math.max(3, p.clear - 1) : 5)}" distR="${emu(p.clear ? Math.max(3, p.clear - 1) : 5)}" simplePos="0" relativeHeight="${n}" behindDoc="${p.beside === 'back' ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(p.rect.x - (p.shift ?? 0))}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="${down === 'page' ? 'page' : 'paragraph'}"><wp:posOffset>${emu(down === 'page' ? p.rect.y : down)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/>${p.beside === 'one' ? '<wp:wrapSquare wrapText="bothSides"/>' : '<wp:wrapNone/>'}`
  return `<w:r><w:drawing>${open}<wp:docPr id="${n}" name="Picture ${n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImage${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:${down === undefined ? 'inline' : 'anchor'}></w:drawing></w:r>`
}

const side = (name: string, e?: Edge) => e ? `<w:${name} w:val="single" w:sz="${Math.max(2, Math.min(48, Math.round(e.thick * 8 * scale)))}" w:space="0" w:color="${colorOf(e.color)}"/>` : `<w:${name} w:val="nil"/>`

function tableXml(t: Table, room: Room, flow: Room, kit: Kit, usual: number): string {
  const rtl = t.way === 'rtl', C = t.xs.length - 1, wide = (c: TableCell) => t.xs[c.col + c.cols] - t.xs[c.col], widths = Array.from({ length: C }, (_, i) => t.xs[i + 1] - t.xs[i])
  // How far from the edge of its cell text begins
  const pads = t.cells.flatMap(c => c.blocks.flatMap(b => b.align === 'center' ? [] : [Math.min(b.rect.x - c.rect.x, c.rect.x + c.rect.width - b.rect.x - b.rect.width)])).filter(v => v >= 0).sort((a, b) => a - b), pad = Math.max(0, Math.min(12, pads.length ? pads[Math.floor(pads.length * 0.2)] - 0.4 : 5))
  // Without lines the columns were cut by guess, and each keeps the distance its own text has
  const leans = (b: Para) => b.align === 'center' ? null : (b.way === 'rtl') === (b.align !== 'end') ? 'right' : 'left', gapOf = (c: TableCell, b: Para, s: 'left' | 'right') => s === 'left' ? b.rect.x - c.rect.x : c.rect.x + c.rect.width - b.rect.x - b.rect.width
  const cols = Array.from({ length: C }, (_, i) => { const of = (s: 'left' | 'right') => { const all = t.cells.flatMap(c => c.col === i && c.cols === 1 ? c.blocks.flatMap(b => leans(b) === s && !b.mark && !b.indent ? [gapOf(c, b, s)] : []) : []).sort((a, b) => a - b), v = all[all.length >> 1]; return v === undefined || Math.abs(v - pad) < 1 ? pad : Math.max(0, v) }; return { left: of('left'), right: of('right') } })
  const rows: string[] = []
  for (let r = 0; r < t.ys.length - 1; r++) {
    const cells: string[] = []
    for (let n = 0; n < C;) {
      const col = rtl ? C - 1 - n : n, c = t.cells.find(x => x.row <= r && x.row + x.rows > r && x.col <= col && x.col + x.cols > col)
      if (!c) { cells.push(`<w:tc><w:tcPr><w:tcW w:w="${twips(widths[col])}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`); n++; continue }
      const first = c.row === r, start = rtl ? c.right : c.left, end = rtl ? c.left : c.right
      const props = `<w:tcPr><w:tcW w:w="${twips(wide(c))}" w:type="dxa"/>${c.cols > 1 ? `<w:gridSpan w:val="${c.cols}"/>` : ''}${c.rows > 1 ? `<w:vMerge${first ? ' w:val="restart"' : ''}/>` : ''}<w:tcBorders>${side('top', c.top)}${side('left', start)}${side('bottom', c.bottom)}${side('right', end)}</w:tcBorders>${c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${colorOf(c.fill)}"/>` : ''}${c.turned ? `<w:textDirection w:val="${c.turned.way === 'up' ? 'btLr' : 'tbRl'}"/>` : ''}${c.stand !== 'top' && !c.turned ? `<w:vAlign w:val="${c.stand}"/>` : ''}</w:tcPr>`
      let inner = first && c.turned ? saidXml(c.turned, kit) : '', at = c.rect.y
      const own = { x0: c.rect.x + cols[c.col].left, x1: c.rect.x + c.rect.width - cols[c.col + c.cols - 1].right }
      // Rows that are only as high as their lines: other computers have fonts that are a little higher
      const lines = c.blocks.reduce((n, b) => n + b.rows, 0), space = c.rect.height - (c.top?.thick ?? 0) / 2 - (c.bottom?.thick ?? 0) / 2 - 0.4, need = c.blocks.reduce((n, b) => n + b.rows * Math.max(b.pitch, Math.max(1.15, b.bits[0].look.natural) * b.size), 0), fit = lines && !c.pictures && need > space && space / lines > c.blocks[0].size * 0.8 ? space / lines : undefined
      // Pictures between its lines, in their order
      const shown = [...first ? c.pictures ?? [] : []], pictures = (before: number) => {
        while (shown.length && shown[0].rect.y < before) {
          const p = shown.shift()!, side = p.align === 'center' ? '<w:jc w:val="center"/>' : p.align === 'end' ? '<w:jc w:val="right"/>' : `<w:ind w:left="${twips(Math.max(0, rtl ? c.rect.x + c.rect.width - p.rect.x - p.rect.width : p.rect.x - c.rect.x))}"/>`
          inner += `<w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:spacing w:before="${twips(Math.max(0, Math.min(p.rect.y - at, c.rect.height - p.rect.height - 2)))}" w:after="0" w:line="240" w:lineRule="auto"/>${side}</w:pPr>${pictureRun(p, kit)}</w:p>`
          at = p.rect.y + p.rect.height
        }
      }
      if (first) c.blocks.forEach((b, i) => {
        pictures(b.rect.y)
        const l = lineOf(b, usual, true)
        let before = b.first - (l.high - l.under) - at
        // A row that is only as high as its line stays so: Word adds the lines around it
        if (c.blocks.length === 1 && b.rows === 1 && c.rows === 1) before = Math.min(before, c.rect.height - l.high * 1.035 - (c.top?.thick ?? 0) - (c.bottom?.thick ?? 0) / 2)
        // A line that only just fits does not have to keep away from the side it does not begin at
        const left = own.x1 - own.x0 - b.rect.width, kept = { x0: Math.min(own.x0, leans(b) === 'right' ? Math.max(c.rect.x, b.rect.x) : Infinity), x1: Math.max(own.x1, leans(b) === 'left' ? Math.min(c.rect.x + c.rect.width, b.rect.x + b.rect.width) : -Infinity) }, near = b.rows > 1 || left > 2 && b.align === 'center' ? kept : b.align === 'center' ? { x0: c.rect.x, x1: c.rect.x + c.rect.width } : leans(b) === 'right' ? { x0: c.rect.x, x1: own.x1 } : { x0: own.x0, x1: c.rect.x + c.rect.width }
        // In a cell the line is as high as the font: what is above it is room, and not a taller line
        inner += paraXml(b, { before: fit ? 0 : i || c.stand === 'top' ? before : 0, fit, room: near, flow: { x0: c.rect.x, x1: c.rect.x + c.rect.width }, usual, cell: true }, kit)
        at = b.last + l.under
      })
      pictures(Infinity)
      cells.push(`<w:tc>${props}${inner || `<w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>`}</w:tc>`)
      n += c.cols
    }
    rows.push(`<w:tr><w:trPr><w:cantSplit/>${t.again && !r ? '<w:tblHeader/>' : ''}<w:trHeight w:val="${twips(t.ys[r + 1] - t.ys[r])}" w:hRule="atLeast"/></w:trPr>${cells.join('')}</w:tr>`)
  }
  const ind = rtl ? flow.x1 - t.xs[C] : t.xs[0] - flow.x0
  return `<w:tbl><w:tblPr>${t.beside ? `<w:tblpPr w:leftFromText="80" w:rightFromText="80" w:vertAnchor="page" w:horzAnchor="page" w:tblpX="${twips(t.xs[0] - (t.shift ?? 0))}" w:tblpY="${twips(t.ys[0])}"/><w:tblOverlap w:val="never"/>` : ''}${rtl ? '<w:bidiVisual/>' : ''}<w:tblW w:w="${twips(t.xs[C] - t.xs[0])}" w:type="dxa"/>${t.beside ? '' : `<w:tblInd w:w="${twips(ind)}" w:type="dxa"/>`}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${(rtl ? [...widths].reverse() : widths).map(w => `<w:gridCol w:w="${twips(w)}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl>`
}

/** The lists: items that follow each other share one, and a new count begins a new one. */
function lists(kit: Kit) {
  const paras: Para[] = []
  for (const f of kit.doc.flows) for (const i of f.items) { if (i.block.kind === 'para') paras.push(i.block); else if (i.block.kind === 'table') for (const c of i.block.cells) paras.push(...c.blocks, ...c.turned?.blocks ?? []); else if (i.block.said) paras.push(...i.block.said.blocks) }
  // The last item of each list that may go on, the inner ones after those they are in
  let open: Para[] = []
  for (const p of paras) {
    if (!p.mark) { if (p.heading) open = []; continue }
    const m = p.mark, n = countMark(p), last = open.find(o => o.mark!.kind === m.kind && o.mark!.before === m.before && o.mark!.after === m.after && o.way === p.way && Math.abs(o.mark!.at - m.at) < p.size && (m.kind === 'bullet' ? o.mark!.text === m.text : n === countMark(o) + 1))
    open = [...open.filter(o => o !== last && o.mark!.at < m.at - 1), p]
    if (last) kit.list.set(p, kit.list.get(last)!)
    else {
      const id = kit.nums.length + 1, hebrew = /[א-ת]/.test(m.text), format = m.kind === 'bullet' ? 'bullet' : m.kind === 'number' ? 'decimal' : hebrew ? 'hebrew1' : m.text.replace(/[^A-Za-z]/g, '') < 'a' ? 'upperLetter' : 'lowerLetter', text = m.kind === 'bullet' ? m.text : `${m.before}%1${m.after}`
      kit.lists.push(`<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="${n || 1}"/><w:numFmt w:val="${format}"/>${m.close ? '<w:suff w:val="space"/>' : ''}<w:lvlText w:val="${safe(text)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${twips(p.indent)}" w:hanging="${twips(Math.max(0, p.indent - m.at))}"/></w:pPr>${runProps(m.look, kit, p.way === 'rtl')}</w:lvl></w:abstractNum>`)
      kit.nums.push(`<w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`)
      kit.list.set(p, { id })
    }
  }
}
const LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת'
function countMark(p: Para): number {
  const m = p.mark!, s = m.text.replace(/[().]/g, '')
  if (m.kind === 'bullet') return 0
  if (m.kind === 'number') return +s
  if (/[א-ת]/.test(s)) return [...s].reduce((n, c) => { const i = LETTERS.indexOf(c); return n + (i < 10 ? i + 1 : i < 19 ? (i - 8) * 10 : (i - 17) * 100) }, 0)
  return s.toLowerCase().charCodeAt(0) - 96
}

function repeatedXml(r: Repeated, tag: 'hdr' | 'ftr', kit: Kit, flow: Flow): string {
  let k = 0
  const wide: Room = { x0: Math.min(...flow.rooms.map(o => o.x0)), x1: Math.max(...flow.rooms.map(o => o.x1)) }
  const xml = r.paras.map(p => paraXml(p, { before: 0, room: r.room, flow: wide, usual: 1.2 }, kit)).join('')
  // The numbers that count pages count them here too
  return `${HEAD}<w:${tag} ${W}>${xml.replace(/<w:r>(<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)<w:t xml:space="preserve">([^<]*)<\/w:t><\/w:r>/g, (all, props: string, text: string) => /\d/.test(text) ? text.split(/(\d+)/).map(t => {
    if (!t) return ''
    const what = /^\d+$/.test(t) ? r.count[k++] : undefined
    return what ? `<w:r>${props}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${props}<w:instrText xml:space="preserve"> ${what === 'page' ? 'PAGE' : 'NUMPAGES'} </w:instrText></w:r><w:r>${props}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${props}<w:t>${t}</w:t></w:r><w:r>${props}<w:fldChar w:fldCharType="end"/></w:r>` : `<w:r>${props}<w:t xml:space="preserve">${t}</w:t></w:r>`
  }).join('') : all)}</w:${tag}>`
}

/** The notes, each with its mark. */
function notesXml(kit: Kit): string {
  const line = (id: number, type: string) => `<w:footnote w:type="${type}" w:id="${id}"><w:p><w:pPr>${kit.doc.way === 'rtl' ? '<w:bidi/>' : ''}<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:${type}/></w:r></w:p></w:footnote>`
  return `${HEAD}<w:footnotes ${W}>${line(-1, 'separator')}${line(0, 'continuationSeparator')}${kit.doc.notes.map((n, i) => `<w:footnote w:id="${i + 1}">${n.paras.map((p, k) => {
    const xml = paraXml(p, { before: k ? Math.max(0, p.first - n.paras[k - 1].last - lineOf(p, 1.2).high) : 0, room: n.room, flow: n.room, usual: 1.2 }, kit)
    return k ? xml : xml.replace('</w:pPr>', `</w:pPr><w:r>${runProps({ ...p.bits[0]?.look ?? kit.body, rise: 'up' }, kit, p.way === 'rtl')}${kit.counted ? '<w:footnoteRef/>' : `<w:t>${safe(n.mark)}</w:t>`}</w:r>`)
  }).join('')}</w:footnote>`).join('')}</w:footnotes>`
}

/** The file Word opens. */
export function docxOf(doc: Written, shots: Map<Block, Shot>, has: Kit['has'] = isHome): Uint8Array {
  const body: Look = { font: doc.font, serif: doc.serif, size: doc.size, bold: false, italic: false, under: false, color: '#000000', natural: 1.2, drop: 0.22 }
  const kit: Kit = { doc, body, shots, media: [], lists: [], nums: [], list: new Map(), font: '', ids: 0, has, fits: new Map(), counted: countNotes(doc.notes) }
  kit.font = fitOf({ ...body, bold: false }, kit, doc.way === 'rtl').font
  lists(kit)
  // What is over and under the pages. The first may be without some of it
  const said = ([[doc.top, 'header', 'default', 'rIdTop'], [doc.foot, 'footer', 'default', 'rIdFoot'], [doc.evenTop, 'header', 'even', 'rIdEvenTop'], [doc.evenFoot, 'footer', 'even', 'rIdEvenFoot']] as Array<[Repeated | undefined, 'header' | 'footer', string, string]>).filter(([r]) => r) as Array<[Repeated, 'header' | 'footer', string, string]>
  const starts = said.map(([r]) => r.starts).find(s => s !== undefined), sides = !!(doc.evenTop || doc.evenFoot), mine = said.filter(([, , type]) => !sides || (type === 'default') === ((starts ?? 1) % 2 === 1)), again = mine.filter(([r]) => r.on.has(0)).map(([r, kind, , id]) => [r, kind, id] as const), alone = doc.pages.length > 1 && again.length < mine.length || !!doc.firstFoot
  if (!alone) again.length = 0
  if (doc.firstFoot) { said.push([doc.firstFoot, 'footer', 'first', 'rIdFirstFoot']) }
  const xml: string[] = []
  let margin = doc.margin
  const fitting = (f?: Flow) => f ? Math.min(1, SHEET / Math.max(f.width, f.height)) : 1
  doc.flows.forEach((flow, n) => {
    scale = fitting(flow)
    const text: Room = flow.columns > 1 ? { x0: Math.min(flow.rooms[flow.rooms.length - 1].x0, flow.rooms[0].x0), x1: Math.max(flow.rooms[0].x1, flow.rooms[flow.rooms.length - 1].x1) } : flow.rooms[0]
    const before = doc.flows[n - 1], sameSheet = (a?: Flow, b?: Flow) => !!a && !!b && Math.abs(a.width - b.width) < 2 && Math.abs(a.height - b.height) < 2, page = flow.items[0]?.page ?? 0, fresh = !before || before.items[before.items.length - 1]?.page !== page
    margin = flow.margin ?? margin
    const gaps = flow.rooms.slice(1).map((r, i) => flow.way === 'rtl' ? flow.rooms[i].x0 - r.x1 : r.x0 - flow.rooms[i].x1), cols = flow.columns > 1 ? `<w:cols w:num="${flow.columns}" w:equalWidth="0">${flow.rooms.map((r, i) => `<w:col w:w="${twips(r.x1 - r.x0)}"${i < gaps.length ? ` w:space="${twips(gaps[i])}"` : ''}/>`).join('')}</w:cols>` : '<w:cols w:space="720"/>'
    const refs = n ? '' : said.map(([, kind, type, id]) => `<w:${kind}Reference w:type="${type}" r:id="${id}"/>`).join('') + again.map(([, kind, id]) => `<w:${kind}Reference w:type="first" r:id="${id}"/>`).join('')
    // Pages without a head do not leave room for one
    const headless = !flow.items.some(it => [doc.top, doc.evenTop].some(r => r?.on.has(it.page) || it.end && r?.on.has(it.end.page)))
    // Where every page was ended on purpose, more room takes nothing from the next one
    const loose = !flow.items.some((it, i) => it.end && it.end.page !== it.page || flow.items[i + 1] && flow.items[i + 1].page !== it.page && flow.items[i + 1].start !== 'page') && (doc.flows[n + 1]?.items[0]?.page ?? -1) !== flow.items[flow.items.length - 1]?.page
    // A little more room at the bottom than there was: a line that comes out higher elsewhere does not move to another page
    const count = kit.counted && (kit.counted.each || kit.counted.start !== 1) ? `<w:footnotePr>${kit.counted.each ? '' : `<w:numStart w:val="${kit.counted.start}"/>`}<w:numRestart w:val="${kit.counted.each ? 'eachPage' : 'continuous'}"/></w:footnotePr>` : ''
    const section = `<w:sectPr>${refs}${count}<w:type w:val="${n && sameSheet(before, flow) && !fresh ? 'continuous' : 'nextPage'}"/><w:pgSz w:w="${twips(flow.width)}" w:h="${twips(flow.height)}"${flow.width > flow.height ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${twips(margin.top)}" w:right="${twips(flow.width - text.x1)}" w:bottom="${twips(Math.max(Math.min(18, Math.max(4, margin.bottom - 10)), margin.bottom - doc.size * (loose ? 3 : doc.squeezed || !kit.has(familyOf(doc.font, doc.serif)) ? 1.7 : 0.6)))}" w:left="${twips(text.x0)}" w:header="${twips(headless ? 10 : Math.max(8, (doc.top ?? doc.evenTop)?.from ?? 35))}" w:footer="${twips(Math.max(8, (doc.foot ?? doc.evenFoot ?? doc.firstFoot)?.from ?? 35))}" w:gutter="0"/>${n || starts === undefined || starts === 1 ? '' : `<w:pgNumType w:start="${starts}"/>`}${cols}${n || !alone ? '' : '<w:titlePg/>'}${flow.way === 'rtl' ? '<w:bidi/>' : ''}</w:sectPr>`
    let at: number | null = null, last = { page: -1, column: -1 }, held: { p: Para; shape: Shape } | null = null
    const out: string[] = [], let_go = () => { if (held) out.push(paraXml(held.p, held.shape, kit)); held = null }
    let hung: Picture[] = [], begins: Flow['items'][number]['start']
    const thin = (line: number, inner = '', props = '') => `<w:p><w:pPr>${props}<w:spacing w:before="0" w:after="0" w:line="${twips(Math.max(1, line))}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>${inner}</w:p>`
    /** What has no paragraph after it to hang on gets one of its own */
    const drop = (start?: Flow['items'][number]['start']) => { if (!hung.length) return false; let_go(); out.push(thin(1, (start === 'column' ? '<w:r><w:br w:type="column"/></w:r>' : '') + hung.map(p => pictureRun(p, kit, 'page')).join(''), start === 'page' ? '<w:pageBreakBefore/>' : '')); hung = []; return true }
    // What stands over a table, or beside it, at its place on the page hangs on something before it: after it may be another page
    const items = [...flow.items]
    for (let i = 1; i < items.length; i++) {
      const b = items[i].block, t = items[i - 1]
      if (b.kind !== 'picture' || b.beside !== 'block' || t.block.kind !== 'table' || t.block.beside || t.page !== items[i].page || t.column !== items[i].column || b.rect.y > t.block.rect.y + t.block.rect.height) continue
      items.splice(i - 1, 2, { ...items[i], start: t.start }, { ...t, start: undefined })
      i = Math.max(0, i - 2)
    }
    for (const [i, { block, page: pg, column, start: at_, end, room: less }] of items.entries()) {
      if (last.page !== pg && drop(begins)) begins = undefined
      const next = items[i + 1]
      let start = at_ ?? begins
      begins = undefined
      const own = doc.pages[pg], room = less ?? (flow.columns > 1 ? flow.rooms[column] : own.room), base = flow.columns > 1 ? flow.rooms[column] : flow.rooms[0], usual = own.habits.pitch
      if (last.page !== pg || last.column !== column) at = start || last.page !== pg || !out.length && !held ? (last.page === pg && !(start === 'column' && fresh) || !out.length && !held && !fresh ? null : flow.columns > 1 && !start && (out.length || held) ? null : margin.top) : null
      if (at === null && !out.length && !held && before && !fresh) { const tail = before.items[before.items.length - 1].block; at = tail.kind === 'para' ? tail.last + lineOf(tail, usual).under : tail.rect.y + tail.rect.height }
      if (block.kind === 'para') {
        const l = lineOf(block, usual), head = block.first - (l.high - l.under) - (block.over ? block.over.gap + block.over.edge.thick : 0)
        let_go()
        let gap = at === null ? 0 : head - at
        const own_ = hung.map(picture => ({ picture, // A line that ends a little lower than the picture begins is over it, and not beside it
          down: picture.beside !== 'one' && picture.beside !== 'both' ? 'page' as const : picture.rect.y - head + (at !== null && at > picture.rect.y && at - picture.rect.y < 7 ? at - picture.rect.y + 0.6 : 0) }))
        hung = []
        // What hangs is measured from the text, whatever is over it
        if (own_.length && gap > 1 && !start) { out.push(thin(gap)); gap = 0 }
        held = { p: gap < 0 && !block.pitch ? { ...block, pitch: Math.max(block.size * 0.9, l.high + gap) } : block, shape: { before: gap, room, flow: base, start, usual, hung: own_, parted: next !== undefined && next.page !== pg } }
        if (held.p !== block && kit.list.has(block)) kit.list.set(held.p, kit.list.get(block)!)
        at = block.last + l.under + (block.under ? block.under.gap + block.under.edge.thick : 0)
      } else {
        const gap = Math.max(0, at === null ? 0 : block.rect.y - at)
        if (block.kind === 'table' && block.beside) {
          let_go()
          begins = start
          if (out[out.length - 1]?.startsWith('<w:tbl>')) out.push(thin(1))
          out.push(tableXml(block, room, base, kit, usual))
          last = { page: pg, column }
          continue
        }
        if (block.kind === 'picture' && block.beside) { hung.push(block); begins = start; last = { page: pg, column }; continue }
        if (drop(start)) start = undefined
        if (block.kind === 'table') {
          if (held && !start) { (held as { shape: Shape }).shape.after = gap; let_go() }
          else { let_go(); if (out.length && out[out.length - 1].startsWith('<w:tbl>') || start || gap > 2) out.push(`<w:p><w:pPr>${start === 'page' ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="0" w:after="0" w:line="${twips(Math.max(1, gap))}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>${start === 'column' ? '<w:r><w:br w:type="column"/></w:r>' : ''}</w:p>`) }
          out.push(tableXml(block, room, base, kit, usual))
        } else {
          let_go()
          const past = own.way === 'rtl' ? block.rect.x - base.x0 : base.x1 - block.rect.x - block.rect.width, jc = block.align === 'center' ? 'center' : block.align === 'end' && past < 3 ? 'right' : '', from = own.way === 'rtl' ? base.x1 - block.rect.x - block.rect.width : block.rect.x - base.x0
          out.push(`<w:p><w:pPr>${start === 'page' ? '<w:pageBreakBefore/>' : ''}${own.way === 'rtl' ? '<w:bidi/>' : ''}<w:spacing w:before="${twips(gap)}" w:after="0" w:line="240" w:lineRule="auto"/>${jc ? `<w:jc w:val="${jc}"/>` : from > 1 ? `<w:ind w:left="${twips(from)}"/>` : ''}</w:pPr>${start === 'column' ? '<w:r><w:br w:type="column"/></w:r>' : ''}${pictureRun(block, kit)}</w:p>`)
        }
        at = block.kind === 'table' && block.tail !== undefined ? block.tail : block.rect.y + block.rect.height
      }
      last = { page: end?.page ?? pg, column: end?.column ?? column }
    }
    drop(begins)
    // Columns are as long as each other only where something comes after them
    const last_ = n === doc.flows.length - 1, even = last_ && flow.columns > 1, end = last_ && !even
    if (!end && held) { (held as { shape: Shape }).shape.section = section; let_go() }
    else { let_go(); if (!end || out[out.length - 1]?.startsWith('<w:tbl>')) out.push(`<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${end ? '' : section}</w:pPr></w:p>`) }
    xml.push(...out)
    if (even) xml.push('<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>', section.replace(refs, '').replace(/<w:type w:val="\w+"\/>/, '<w:type w:val="continuous"/>').replace(cols, '<w:cols w:space="720"/>'))
    if (end) xml.push(section)
  })
  scale = fitting(doc.flows[0])
  const font = safe(kit.font), size = Math.round(doc.size * 2), rtl = doc.way === 'rtl', levels = [1, 2, 3, 4].map(n => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:bCs/></w:rPr></w:style>`).join('')
  const flow = doc.flows[0] ?? { rooms: [{ x0: 0, x1: 0 }] } as Flow, files: Record<string, Uint8Array> = {}, extra: Array<[string, string, string]> = []
  const put = (name: string, s: string) => { files[name] = strToU8(s) }
  for (const [r, kind, type, id] of said) { const file = `${kind}${type === 'even' ? 2 : type === 'first' ? 3 : 1}.xml`; put(`word/${file}`, repeatedXml(r, kind === 'header' ? 'hdr' : 'ftr', kit, flow)); extra.push([id, kind, file]) }
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', T = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
  if (doc.notes.length) { put('word/footnotes.xml', notesXml(kit)); extra.push(['rIdNotes', 'footnotes', 'footnotes.xml']) }
  put('[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${T}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${T}.styles+xml"/><Override PartName="/word/settings.xml" ContentType="${T}.settings+xml"/>${kit.nums.length ? `<Override PartName="/word/numbering.xml" ContentType="${T}.numbering+xml"/>` : ''}${extra.map(([, type, file]) => `<Override PartName="/word/${file}" ContentType="${T}.${type}+xml"/>`).join('')}</Types>`)
  put('_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`)
  put('word/document.xml', `${HEAD}<w:document ${W}><w:body>${xml.join('')}</w:body></w:document>`)
  put('word/styles.xml', `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="he-IL"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>${rtl ? '<w:pPr><w:widowControl w:val="0"/></w:pPr>' : '<w:pPr><w:widowControl w:val="0"/></w:pPr>'}</w:style>${levels}</w:styles>`)
  put('word/settings.xml', `${HEAD}<w:settings ${W}><w:zoom w:percent="100"/>${doc.mirrored ? '<w:mirrorMargins/>' : ''}<w:defaultTabStop w:val="720"/>${sides ? '<w:evenAndOddHeaders/>' : ''}<w:characterSpacingControl w:val="doNotCompress"/>${doc.notes.length ? '<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>' : ''}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="${doc.squeezed || !doc.flows.some(f => f.items.some(i => i.block.kind === 'para' ? i.block.align === 'both' : i.block.kind === 'table' && i.block.cells.some(c => c.blocks.some(b => b.align === 'both')))) ? 15 : 14}"/></w:compat></w:settings>`)
  if (kit.nums.length) put('word/numbering.xml', `${HEAD}<w:numbering ${W}>${kit.lists.join('')}${kit.nums.join('')}</w:numbering>`)
  put('word/_rels/document.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rIdSettings" Type="${R}/settings" Target="settings.xml"/>${kit.nums.length ? `<Relationship Id="rIdLists" Type="${R}/numbering" Target="numbering.xml"/>` : ''}${extra.map(([id, type, file]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${file}"/>`).join('')}${kit.media.map((m, i) => `<Relationship Id="rIdImage${i + 1}" Type="${R}/image" Target="media/${m.name}"/>`).join('')}</Relationships>`)
  for (const m of kit.media) files[`word/media/${m.name}`] = m.bytes
  scale = 1
  return zipSync(files)
}
