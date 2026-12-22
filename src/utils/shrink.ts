import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream, type PDFObject } from 'pdf-lib'
import { shown } from './pdfExport'
import { sweep } from './copyPages'

/*
 * A smaller file with the same pages: text stays text. What weighs is nearly
 * always the pictures, so they are saved again, no finer than paper needs; what
 * nothing in the file refers to any more is left out.
 */
const N = (name: string) => PDFName.of(name)
/** Dots to an inch, and how well the picture is kept. */
export const LEVELS = { light: { dpi: 200, quality: 0.8 }, middle: { dpi: 150, quality: 0.65 }, strong: { dpi: 100, quality: 0.5 } } as const
export type Level = keyof typeof LEVELS

const number = (dict: PDFDict, ...names: string[]) => { for (const n of names) { const v = dict.lookup(N(n)); if (v instanceof PDFNumber) return v.asNumber() } return 0 }
const filters = (dict: PDFDict): string[] => {
  const f = dict.lookup(N('Filter'))
  return f instanceof PDFName ? [f.decodeText()] : f instanceof PDFArray ? f.asArray().map((_, i) => f.lookup(i, PDFName).decodeText()) : []
}
/** How many numbers make a dot, for the kinds a browser shows as they are. 0 for the others. */
function channels(dict: PDFDict): number {
  const cs = dict.lookup(N('ColorSpace'))
  if (cs === N('DeviceRGB')) return 3
  if (cs === N('DeviceGray')) return 1
  if (!(cs instanceof PDFArray)) return 0
  const kind = cs.lookup(0)
  if (kind === N('CalRGB')) return 3
  if (kind === N('CalGray')) return 1
  const profile = kind === N('ICCBased') ? cs.lookup(1) : null
  const n = profile instanceof PDFStream ? number(profile.dict, 'N') : 0
  return n === 1 || n === 3 ? n : 0
}

/** Undoes what a writer does to rows so that they pack better (PNG's way). Null for another way. */
function rows(data: Uint8Array, parms: PDFDict | undefined, width: number, height: number, n: number): Uint8Array | null {
  const way = parms ? number(parms, 'Predictor') || 1 : 1, line = width * n
  if (way === 1) return data.length >= line * height ? data : null
  if (way < 10 || (number(parms!, 'Colors') || 1) !== n || number(parms!, 'Columns') !== width) return null
  if (data.length < (line + 1) * height) return null
  const out = new Uint8Array(line * height)
  for (let y = 0; y < height; y++) {
    const from = y * (line + 1), type = data[from], to = y * line
    for (let x = 0; x < line; x++) {
      const left = x >= n ? out[to + x - n] : 0, up = y ? out[to + x - line] : 0, corner = x >= n && y ? out[to + x - line - n] : 0
      let add = 0
      if (type === 1) add = left
      else if (type === 2) add = up
      else if (type === 3) add = (left + up) >> 1
      else if (type === 4) {
        const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner)
        add = a <= b && a <= c ? left : b <= c ? up : corner
      }
      out[to + x] = data[from + 1 + x] + add
    }
  }
  return out
}

/** A photo may say which way the camera was held. Browsers turn it by that; readers of PDF do not. */
function withoutNotes(jpeg: Uint8Array): Uint8Array {
  const kept = [jpeg.subarray(0, 2)]
  let at = 2
  while (at + 4 < jpeg.length && jpeg[at] === 0xff && jpeg[at + 1] !== 0xda) {
    const next = at + 2 + (jpeg[at + 2] << 8 | jpeg[at + 3])
    if (jpeg[at + 1] !== 0xe1) kept.push(jpeg.subarray(at, next))
    at = next
  }
  const all = new Uint8Array(kept.reduce((n, p) => n + p.length, jpeg.length - at))
  let to = 0
  for (const p of [...kept, jpeg.subarray(at)]) { all.set(p, to); to += p.length }
  return all
}

/** The picture as the browser can draw it, or null when it had better be left alone. */
async function read(image: PDFRawStream, width: number, height: number): Promise<ImageBitmap | null> {
  const { dict } = image, how = filters(dict), n = channels(dict)
  if (!n || number(dict, 'BitsPerComponent') !== 8) return null
  if (how.length === 1 && how[0] === 'DCTDecode')
    return createImageBitmap(new Blob([withoutNotes(image.contents) as BlobPart], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' }).catch(() => null)
  if (how.length !== 1 || how[0] !== 'FlateDecode') return null
  const said = dict.lookup(N('DecodeParms')), parms = said instanceof PDFArray ? said.lookup(0) : said
  const data = rows(decodePDFRawStream(PDFRawStream.of(dict, image.contents)).decode(), parms instanceof PDFDict ? parms : undefined, width, height, n)
  if (!data) return null
  const dots = new ImageData(width, height)
  for (let i = 0, p = 0; i < width * height * n; i += n, p += 4) {
    dots.data[p] = data[i]; dots.data[p + 1] = data[n === 3 ? i + 1 : i]; dots.data[p + 2] = data[n === 3 ? i + 2 : i]; dots.data[p + 3] = 255
  }
  return createImageBitmap(dots)
}

/**
 * The same file, smaller. It may come out no smaller at all: whoever asks must
 * look. `onPicture` hears how far it got.
 */
export async function shrink(plain: Uint8Array, level: Level, onPicture: (at: number, of: number) => void = () => {}): Promise<Uint8Array> {
  const doc = await PDFDocument.load(plain, { updateMetadata: false }), { context } = doc, { dpi, quality } = LEVELS[level]
  sweep(context)
  // A picture covers a page at most, so what is finer than the largest page needs is never seen
  const [W, H] = doc.getPages().reduce(([w, h], p) => { const s = shown(p); return [Math.max(w, s.width, s.height), Math.max(h, Math.min(s.width, s.height))] }, [0, 0])
  const all = context.enumerateIndirectObjects()
  // What gives another picture its transparency is not a picture of its own
  const masks = new Set<PDFObject | undefined>(), matte = (o: unknown) => o instanceof PDFStream && o.dict.has(N('Matte'))
  for (const [, o] of all) if (o instanceof PDFStream) for (const k of ['SMask', 'Mask']) masks.add(o.dict.get(N(k)))
  const pictures = all.filter((x): x is [PDFRef, PDFRawStream] => {
    const [ref, o] = x
    if (!(o instanceof PDFRawStream) || o.dict.lookup(N('Subtype')) !== N('Image') || masks.has(ref) || o.contents.length < 8000) return false
    return o.dict.lookup(N('ImageMask')) !== PDFBool.True && !o.dict.has(N('Decode')) && !(o.dict.lookup(N('Mask')) instanceof PDFArray) && !matte(o.dict.lookup(N('SMask')))
  })
  const canvas = document.createElement('canvas')
  for (const [i, [ref, image]] of pictures.entries()) {
    onPicture(i + 1, pictures.length)
    const { dict } = image, width = number(dict, 'Width'), height = number(dict, 'Height')
    // More than a phone can hold
    if (!width || !height || width * height > 80_000_000) continue
    const drawn = await read(image, width, height)
    if (!drawn) continue
    const s = Math.min(1, (W / 72 * dpi) / Math.max(width, height), (H / 72 * dpi) / Math.min(width, height))
    canvas.width = Math.max(1, Math.round(width * s)); canvas.height = Math.max(1, Math.round(height * s))
    const g = canvas.getContext('2d', { alpha: false })!
    g.imageSmoothingQuality = 'high'
    g.drawImage(drawn, 0, 0, canvas.width, canvas.height)
    drawn.close()
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', quality))
    // Lines and flat colours pack better the way they were, and look better
    if (!blob || blob.size > image.contents.length * 0.85) continue
    const next = dict.clone(context)
    next.set(N('Width'), PDFNumber.of(canvas.width)); next.set(N('Height'), PDFNumber.of(canvas.height))
    next.set(N('Filter'), N('DCTDecode')); next.delete(N('DecodeParms'))
    if (channels(dict) === 1) next.set(N('ColorSpace'), N('DeviceRGB'))
    context.assign(ref, PDFRawStream.of(next, new Uint8Array(await blob.arrayBuffer())))
  }
  canvas.width = 0
  // Whatever was written without packing it
  for (const [ref, o] of context.enumerateIndirectObjects()) if (o instanceof PDFRawStream && !o.dict.has(N('Filter')) && o.contents.length > 200 && o.dict.lookup(N('Type')) !== N('Metadata')) {
    const packed = context.flateStream(o.contents)
    if (packed.contents.length >= o.contents.length) continue
    for (const [k, v] of o.dict.entries()) if (k !== N('Length')) packed.dict.set(k, v)
    context.assign(ref, packed)
  }
  sweep(context)
  return doc.save({ addDefaultPage: false, updateFieldAppearances: false })
}
