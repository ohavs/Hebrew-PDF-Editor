import { beginText, endText, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFOperator, PDFOperatorNames, popGraphicsState, pushGraphicsState, setCharacterSpacing, setCharacterSqueeze, setFillingRgbColor, setFontAndSize, setTextMatrix, setTextRenderingMode, type PDFPage, type PDFRef } from 'pdf-lib'
import { asUnicode, fontIn, HEBREW, lettersOf, TURNED, WIDE } from '../ocr/layer'
import type { TextBoxAnnotation } from '../store/types'
import { drawPath, rgb, type Mapper } from './bake'
import { boxPath, centre, turn, turnOf } from './geometry'
import { fontOf, needFont, setting, styleOf, widthOf, type TextStyle } from './text'

/** Letters that are likely, whose widths a font tells */
const USUAL = [[0x20, 0x7e], [0xa0, 0xff], [0x5be, 0x5be], [0x5d0, 0x5ea], [0x5f3, 0x5f4], [0x2010, 0x2015], [0x2018, 0x201e], [0x2022, 0x2022], [0x2026, 0x2026], [0x20aa, 0x20ac]]
const fonts = new WeakMap<PDFDocument, Map<string, PDFRef>>()
let pen: CanvasRenderingContext2D | null = null

/** A font that has its name, the widths of its letters and no drawings: enough for whoever takes the words out of the file. */
function named(doc: PDFDocument, a: TextStyle): PDFRef {
  const own = fonts.get(doc) ?? fonts.set(doc, new Map()).get(doc)!, bold = a.fontWeight === 'bold', italic = a.fontStyle === 'italic'
  const name = a.fontFamily.replace(/\s/g, '') + (bold || italic ? `-${bold ? 'Bold' : ''}${italic ? 'Italic' : ''}` : ''), had = own.get(name)
  if (had) return had
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = fontOf(a, 100)
  const { context: c } = doc, base = PDFName.of(name), serif = /times|frank|david|serif/i.test(name) && !/sans/i.test(name)
  const wide = USUAL.flatMap(([from, to]) => [from, Array.from({ length: to - from + 1 }, (_, i) => Math.round(pen!.measureText(String.fromCharCode(from + i)).width * 10))])
  const about = c.register(c.obj({ Type: 'FontDescriptor', FontName: base, Flags: 4 | (serif ? 2 : 0) | (italic ? 64 : 0) | (bold ? 1 << 18 : 0), FontBBox: [-200, -250, 1200, 950], ItalicAngle: italic ? -12 : 0, Ascent: 905, Descent: -212, CapHeight: 716, StemV: bold ? 140 : 80 }))
  const inner = c.register(c.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: base, CIDSystemInfo: c.obj({ Registry: PDFHexString.of('41646f6265'), Ordering: PDFHexString.of('4964656e74697479'), Supplement: 0 }), FontDescriptor: about, DW: 540, W: wide }))
  const font = c.register(c.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: base, Encoding: 'Identity-H', DescendantFonts: [inner], ToUnicode: c.register(c.flateStream(asUnicode())) }))
  own.set(name, font)
  return font
}

interface Word { text: string; style: TextStyle; /** Where in the text of the box it begins and ends */ at: number; to: number; x: number; y: number; width: number; more: number }
/** A gap that whoever reads the file takes for a space, in sizes of the letters */
const GAP = 0.23
/**
 * What is written at once, in the order it is read: Hebrew word by word, and what goes from
 * left to right together. The letters of each stand as they do on paper.
 */
function wordsOf(a: TextBoxAnnotation): Word[] {
  // What is put after each letter is put after the last one too, and is not of the word
  const after = a.letterSpacing ?? 0
  const out = setting(a, true).sort((p, q) => p.at - q.at).flatMap(p => {
    const look = { ...p.style, spans: undefined }, wide = (s: string) => widthOf(look, s) + p.more * (s.split(' ').length - 1), right = p.x + p.width
    const word = (text: string, at: number, to: number, x: number, width: number): Word => ({ text, style: p.style, at: p.at + at, to: p.at + to, x, y: p.y, width: Math.max(0.1, width - after), more: p.more })
    if (!p.rtl) { const text = p.text.trim(), at = p.text.indexOf(text); return text ? [word(text, at, at + text.length, p.x + wide(p.text.slice(0, at)), wide(text))] : [] }
    // Signs without letters are not known to be Hebrew, and are put in order by where each of them stands
    return [...p.text.matchAll(/\S+/g)].flatMap(({ 0: whole, index }) => (HEBREW.test(whole) ? [whole] : [...whole]).map((s, i) => {
      const at = index + (s === whole ? 0 : i), width = wide(s)
      return word([...s].reverse().map(l => TURNED[l] ?? l).join(''), at, at + s.length, right - wide(p.text.slice(0, at)) - width + after, width)
    }))
  })
  // Where letters are pushed together so are the words, which would then be read as one
  out.forEach((w, i) => {
    const next = out[i + 1]
    if (!next || next.y !== w.y || next.at === w.to) return
    const [l, r] = next.x < w.x ? [next, w] : [w, next], less = (GAP * a.fontSize - (r.x - l.x - l.width)) / 2
    if (less > 0 && less < a.fontSize * 0.2) { if (l.text.length > 1) l.width -= less; else l.x -= less; r.x += less; r.width -= less }
  })
  return out
}

/**
 * Writes the text of a box on a page as text. `seen`: in its own typeface and colours, for
 * a program that reads the file and makes another one of it. If not, it is laid under the
 * picture of the box, to be searched and copied.
 */
export async function writeText(doc: PDFDocument, page: PDFPage, map: Mapper, a: TextBoxAnnotation, seen: boolean) {
  await needFont(a)
  const r = a.rect, mid = centre(r), deg = turnOf(a), angle = (map.turn - deg) * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle), size = a.fontSize
  const place = (x: number, y: number) => map.point(turn({ x: r.x + x, y: r.y + y }, mid, deg)), all = setting(a, true), words = wordsOf(a)
  if (seen) {
    const s = styleOf(a), flat = (x: number, y: number, width: number, height: number, look: Parameters<typeof drawPath>[3]) => drawPath(page, { ...map, point: p => map.point(turn(p, mid, deg)) }, boxPath({ x: r.x + x, y: r.y + y, width, height }), { ...look, butt: true })
    if (s.background || s.borderWidth) flat(0, 0, r.width, r.height, { fill: s.background ?? undefined, stroke: s.borderWidth ? s.borderColor : undefined, width: s.borderWidth })
    for (const p of all) if (p.shade) flat(p.x, p.y - size * 0.86, p.width, size * 1.12, { fill: p.shade })
    for (const p of all) {
      const thick = Math.max(0.6, size * 0.055), fill = p.style.color
      if (p.style.textDecoration.includes('underline')) flat(p.x, p.y + size * 0.12, p.width, thick, { fill })
      if (p.style.textDecoration.includes('line-through')) flat(p.x, p.y - size * 0.28, p.width, thick, { fill })
    }
  }
  const out: PDFOperator[] = [pushGraphicsState(), beginText(), setTextRenderingMode(seen ? 0 : 3)]
  for (const { text, style, x: from, y: base, width, more } of words) {
    const font = page.node.newFontDictionary('Text', seen ? named(doc, style) : fontIn(doc)), { x, y } = place(from, base)
    out.push(setFontAndSize(font, size), setTextMatrix(cos, sin, -sin, cos, x, y))
    if (!seen) { out.push(setCharacterSqueeze(Math.max(1, width / (text.length * WIDE * size) * 100)), PDFOperator.of(PDFOperatorNames.ShowText, [lettersOf(text)])); continue }
    // Between the letters goes what was put there, and what they are nearer to each other in pairs than one by one
    pen!.font = fontOf(style, 100)
    const alone = [...text].reduce((n, l) => n + pen!.measureText(l).width * size / 100, 0), gaps = text.split(' ').length - 1
    out.push(setFillingRgbColor(...rgb(style.color)), setCharacterSpacing((width - alone - gaps * more) / Math.max(1, text.length - 1)))
    const parts = doc.context.obj([])
    text.split(/(?<= )/).forEach(word => { parts.push(lettersOf(word)); if (more && word.endsWith(' ')) parts.push(PDFNumber.of(-more / size * 1000)) })
    out.push(PDFOperator.of(PDFOperatorNames.ShowTextAdjusted, [parts]))
  }
  page.pushOperators(...out, endText(), popGraphicsState())
}
