import { PDFDocument, PDFName, type PDFPage, type PDFRef, type PDFOperator, PDFHexString, pushGraphicsState, popGraphicsState, beginText, endText, setTextRenderingMode, setFontAndSize, setCharacterSqueeze, setTextMatrix, showText } from 'pdf-lib'
import type { Line, Word } from './words'

/** A font with one letter, which is as large as a letter but has no surface: some programs leave out what has no size */
const FONT = 'AAEAAAAKAIAAAwAgT1MvMkVkRBQAAAEoAAAAYGNtYXAADABzAAABkAAAADRnbHlmGVn8egAAAcwAAAAeaGVhZGELQ5wAAACsAAAANmhoZWEFegEuAAAA5AAAACRobXR4AfQAAAAAAYgAAAAGbG9jYQAPAAAAAAHEAAAABm1heHAABAAGAAABCAAAACBuYW1lAWgJXwAAAewAAAAqcG9zdAADAAAAAAIYAAAAIAABAAAAAQAAFBV+3V8PPPUAAwPoAAAAAAAAAAAAAAAAAAAAAAAA/zgB9AOEAAAAAwACAAAAAAAAAAEAAAOE/zgAAAH0AAAAAAH0AAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwH0AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAACAAIAOE/zgAAAOEAMgAAAAAAAAAAAAAAAAAAAAgAAAB9AAAAAAAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAIP//AAAAIP///+EAAQAAAAAAAAAAAA8AAAABAAD/OAH0A4QAAwAAFQkCAfT+DAH0yARM+7QETAAAAAAAAgAeAAMAAQQJAAEADAAAAAMAAQQJAAYADAAAAFUAbgBzAGUAZQBuAAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='

const N = (s: string) => PDFName.of(s)
/** How wide each letter that is not seen is, for a size of 1 */
export const WIDE = .5
/** Letters by their places in Unicode */
export const lettersOf = (s: string) => PDFHexString.of(Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join(''))
const fonts = new WeakMap<PDFDocument, PDFRef>()
/** Says of a font that the number of each letter is its place in Unicode. */
export function asUnicode(): string {
  const hex = (n: number) => n.toString(16).padStart(4, '0'), rows = Array.from({ length: 256 }, (_, i) => `<${hex(i << 8)}> <${hex(i << 8 | 255)}> <${hex(i << 8)}>`)
  const blocks = [rows.slice(0, 100), rows.slice(100, 200), rows.slice(200)].map(b => `${b.length} beginbfrange\n${b.join('\n')}\nendbfrange`).join('\n')
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${blocks}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`
}
/** The font of the words that are not seen. Each letter's number is its place in Unicode, and all of them are the same empty drawing. */
export function fontIn(doc: PDFDocument): PDFRef {
  const had = fonts.get(doc)
  if (had) return had
  const { context: c } = doc, file = Uint8Array.from(atob(FONT), l => l.charCodeAt(0)), glyphs = new Uint8Array(131072)
  for (let i = 1; i < glyphs.length; i += 2) glyphs[i] = 1
  const put = (bytes: Uint8Array | string, more = {}) => c.register(c.flateStream(bytes, more)), name = N('Unseen')
  const about = c.register(c.obj({ Type: 'FontDescriptor', FontName: name, Flags: 4, FontBBox: [0, -200, 500, 900], ItalicAngle: 0, Ascent: 900, Descent: -200, CapHeight: 900, StemV: 80, FontFile2: put(file, { Length1: file.length }) }))
  const inner = c.register(c.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: name, CIDSystemInfo: c.obj({ Registry: PDFHexString.of('41646f6265'), Ordering: PDFHexString.of('4964656e74697479'), Supplement: 0 }), FontDescriptor: about, DW: WIDE * 1000, CIDToGIDMap: put(glyphs) }))
  const font = c.register(c.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: name, Encoding: 'Identity-H', DescendantFonts: [inner], ToUnicode: put(asUnicode()) }))
  fonts.set(doc, font)
  return font
}

export const HEBREW = /[\u0590-\u05ff]/, TURNED: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' }
/** As the letters stand on paper, from left to right. Whoever takes the text out of a file expects this, and puts it back in order. */
export function asPrinted(word: string): string {
  if (!HEBREW.test(word)) return word
  // From the right, but what is written from left to right inside it stays so
  return [...word].reverse().map(l => TURNED[l] ?? l).join('').replace(/[A-Za-z0-9](?:[^\u0590-\u05ff]*[A-Za-z0-9])?/g, s => [...s].reverse().map(l => TURNED[l] ?? l).join(''))
}

/** How wide a word is in most typefaces, for a size of 1 */
const usual = (w: string) => [...w].reduce((n, l) => n + (/[וזיןIijlt1.,:;'"!|()\-]/.test(l) ? .3 : /[A-Z]/.test(l) ? .66 : .54), 0)
const middle = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1]
/** Where the letters of a line stand and how large they are, from boxes that hold only the ink. In the units of the boxes. */
export function setting(words: Word[]): { base: number; size: number } {
  const below = /[ךןףץקgjpqy,;()[\]{}|/\\@₪]/, flat = words.filter(w => !below.test(w.text) && /[\p{L}\p{N}]/u.test(w.text))
  const base = flat.length ? middle(flat.map(w => w.y1)) : middle(words.map(w => w.y1 - (w.y1 - w.y0) * .2))
  // Hebrew letters, but ל, stand as high as each other, and capitals and digits a little higher
  const sizes = flat.flatMap(w => HEBREW.test(w.text) ? w.text.includes('ל') || /[^א-ת]/.test(w.text) ? [] : [(base - w.y0) / .61] : /[A-Z0-9bdfhklt]/.test(w.text) ? [(base - w.y0) / .72] : [(base - w.y0) / .53])
  // A speck over a letter makes it look tall, but not wide
  const tall = sizes.length ? middle(sizes) : Math.max(...words.map(w => w.y1 - w.y0)), wide = words.reduce((n, w) => n + w.x1 - w.x0, 0) / words.reduce((n, w) => n + usual(w.text), 0)
  return { base, size: Math.max(wide * .7, Math.min(wide * 1.35, tall)) }
}

/**
 * Writes the words of a page on it, where they are in the picture and not to be seen, so
 * that they can be searched, marked and copied. `turn` is how the page is turned when it
 * is shown the way it was read.
 */
export function writeWords(doc: PDFDocument, page: PDFPage, lines: Line[], turn = page.getRotation().angle) {
  if (!lines.length) return
  const crop = page.getCropBox(), side = ((turn % 360) + 360) % 360, W = side % 180 ? crop.height : crop.width, H = side % 180 ? crop.width : crop.height
  const from = side * Math.PI / 180, cos = Math.round(Math.cos(from)), sin = Math.round(Math.sin(from))
  const place = (x: number, y: number) => side === 90 ? [crop.x + crop.width - y, crop.y + x] : side === 180 ? [crop.x + crop.width - x, crop.y + crop.height - y] : side === 270 ? [crop.x + y, crop.y + crop.height - x] : [crop.x + x, crop.y + y]
  const name = page.node.newFontDictionary('Unseen', fontIn(doc))
  const out: PDFOperator[] = [pushGraphicsState(), beginText(), setTextRenderingMode(3)]
  for (const { words } of lines) {
    const inPoints = words.map(w => ({ ...w, x0: w.x0 * W, x1: w.x1 * W, y0: w.y0 * H, y1: w.y1 * H })), { base, size } = setting(inPoints), s = Math.max(1, Math.round(size * 10) / 10)
    out.push(setFontAndSize(name, s))
    for (const w of inPoints) {
      const text = asPrinted(w.text), [x, y] = place(w.x0, H - base)
      out.push(setCharacterSqueeze(Math.max(1, (w.x1 - w.x0) / (text.length * WIDE * s) * 100)), setTextMatrix(cos, sin, -sin, cos, x, y), showText(lettersOf(text)))
    }
  }
  out.push(endText(), popGraphicsState())
  page.pushOperators(...out)
}
