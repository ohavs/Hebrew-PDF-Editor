import { clean, lightOn, type Light, type Look } from './clean'
import { bends, type Picture } from './edges'
import { borderNear, exactly, lookAt, type Found } from './find'
import type { Quad } from './fit'
import { flatten, proportions, sheetFor, shrink, sizeIn } from './flat'
import { GRID, SIDE, readNet, type Net } from './net'

/** All the work on photographs, away from the screen. One thing at a time, in the order asked. */
export type Ask =
  | { type: 'begin'; kernel: string; page: string; light: string }
  /** Where is the page? For the camera, which asks again and again. The picture is small and square, `shape` is its width by its height before that. */
  | { type: 'look'; id: number; picture: ImageBitmap; shape: number }
  /** Its edges, exactly, in a photograph that was taken */
  | { type: 'find'; id: number; photo: Blob }
  | { type: 'make'; id: number; of: number; photo: Blob; quad: Quad; turn: number; look: Look }
/** `ink`: one bit for each dot, 1 for white, for a page that is only ink. */
export interface Made { picture: Blob; width: number; height: number; sheet: [number, number]; ink: Uint8Array<ArrayBuffer> | null }
export type Tell = { id: number; found: Found; size: [number, number] } | { id: number; made: Made } | { id: number; error: string }

/** The longer side of a page that is made: 300 dots to an inch of A4 would be 3508, which a phone's camera does not give */
const MOST = 2700
let page: Promise<Net>, light: Promise<Net>

const surface = (w: number, h: number) => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
function picture(from: ImageBitmap, w: number, h: number): Picture {
  const c = surface(w, h)
  c.imageSmoothingQuality = 'high'
  c.drawImage(from, 0, 0, w, h)
  return c.getImageData(0, 0, w, h)
}
/** The photograph, no larger than `most`, and the size it has */
async function open(photo: Blob, most: number): Promise<Picture> {
  const b = await createImageBitmap(photo), k = Math.min(1, most / Math.max(b.width, b.height)), p = picture(b, Math.round(b.width * k), Math.round(b.height * k))
  b.close()
  return p
}
async function find(photo: Blob): Promise<{ found: Found; size: [number, number] }> {
  const pic = await open(photo, 1600)
  return { found: exactly(pic, await page), size: [pic.width, pic.height] }
}

/** The last page that was laid flat, and the light on it: another look or another turn of it needs no more */
let last: { key: string; flat: Picture; light: Light | null; ratio: number } | null = null
async function layFlat(of: number, photo: Blob, quad: Quad) {
  const key = `${of} ${JSON.stringify(quad)}`
  if (last?.key === key) return last
  last = null
  const pic = await open(photo, 4200), ratio = proportions(quad, pic.width, pic.height), [w, h] = sizeIn(quad, pic.width, pic.height, ratio, MOST), near = borderNear(pic, quad, await page)
  return last = { key, flat: flatten(pic, quad, w, h, bends(pic, quad, near.part, near.border)), light: null, ratio }
}
async function make(of: number, photo: Blob, quad: Quad, turn: number, look: Look): Promise<Made> {
  const it = await layFlat(of, photo, quad), { ratio } = it
  let { flat } = it
  if (look !== 'photo') {
    if (!it.light) { const [b, g, r] = (await light)(shrink(flat, SIDE, SIDE).data); it.light = lightOn(flat, { rgb: [r, g, b], g: GRID }) }
    flat = clean({ ...flat, data: flat.data.slice() }, it.light, look)
  }
  const { width: fw, height: fh } = flat, side = turn % 2 === 1, W = side ? fh : fw, H = side ? fw : fh, from = surface(fw, fh), c = surface(W, H)
  from.putImageData(new ImageData(flat.data as Uint8ClampedArray<ArrayBuffer>, fw, fh), 0, 0)
  if (quad.some(p => Math.min(p.x, p.y, 1 - p.x, 1 - p.y) < 0)) {
    // White where the photograph was not
    const seen = surface(it.flat.width, it.flat.height)
    seen.putImageData(new ImageData(it.flat.data as Uint8ClampedArray<ArrayBuffer>, it.flat.width, it.flat.height), 0, 0)
    from.globalCompositeOperation = 'destination-in'
    from.drawImage(seen.canvas, 0, 0, fw, fh)
    from.globalCompositeOperation = 'destination-over'
    from.fillStyle = '#fff'
    from.fillRect(0, 0, fw, fh)
  }
  c.translate(W / 2, H / 2)
  c.rotate(turn * Math.PI / 2)
  c.drawImage(from.canvas, -fw / 2, -fh / 2)
  const [sw, sh] = sheetFor(ratio), sheet: [number, number] = side ? [sh, sw] : [sw, sh]
  let ink: Uint8Array<ArrayBuffer> | null = null
  if (look === 'ink') {
    const { data } = c.getImageData(0, 0, W, H), row = Math.ceil(W / 8)
    ink = new Uint8Array(row * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4] > 127) ink[y * row + (x >> 3)] |= 128 >> (x & 7)
  }
  return { picture: await c.canvas.convertToBlob(look === 'ink' ? { type: 'image/png' } : { type: 'image/jpeg', quality: look === 'photo' ? .88 : .82 }), width: W, height: H, sheet, ink }
}

const net = async (kernel: Promise<ArrayBuffer>, weights: string) => readNet(await kernel, await (await fetch(weights)).arrayBuffer())
const tell = (m: Tell, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer)
let line: Promise<unknown> = Promise.resolve()
self.onmessage = ({ data: m }: MessageEvent<Ask>) => {
  if (m.type === 'begin') {
    const kernel = fetch(m.kernel).then(r => r.arrayBuffer())
    page = net(kernel, m.page)
    light = net(kernel, m.light)
    light.catch(() => {})
    return
  }
  line = line.then(async () => {
    try {
      if (m.type === 'look') {
        const size: [number, number] = [m.picture.width, m.picture.height], small = picture(m.picture, SIDE, SIDE)
        m.picture.close()
        tell({ id: m.id, found: lookAt(small.data, await page, m.shape), size })
      } else if (m.type === 'find') tell({ id: m.id, ...await find(m.photo) })
      else { const made = await make(m.of, m.photo, m.quad, m.turn, m.look); tell({ id: m.id, made }, made.ink ? [made.ink.buffer] : []) }
    } catch (e) { tell({ id: m.id, error: String(e) }) }
  })
}
