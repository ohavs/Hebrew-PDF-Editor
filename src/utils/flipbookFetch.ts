/**
 * Pulling a FlipHTML5 publication down as page images.
 *
 * A flipbook is not a document — it is a web page that shows one JPEG per
 * page. Given the address, the pages can be collected and bound into a PDF,
 * which is the whole of what the conversion sites do, minus the watermark they
 * stamp on the result.
 *
 * The catch is the same-origin policy. A browser will only hand a script the
 * bytes of another site's image if that site says so, and no promise can be
 * made here about whether it does — there is no server in this app to fetch on
 * the page's behalf. So the attempt is made honestly and, when the browser
 * refuses, said plainly rather than reported as a broken conversion.
 */

export interface FlipbookSource {
  /** Everything up to and including the trailing slash. */
  base: string
  /** The account and publication the address names. */
  uid: string
  bookId: string
}

/**
 * The publication an address points at.
 *
 * FlipHTML5 addresses come in a few shapes — the marketing host, the reader
 * host, with or without an index page — and all of them carry the same two
 * identifiers.
 */
export function parseFlipbookUrl(input: string): FlipbookSource | null {
  const raw = input.trim()
  if (!raw) return null
  let url: URL
  try {
    // An address copied from the address bar often arrives without its scheme,
    // and "online.fliphtml5.com/x/y" is not a URL as far as the parser is
    // concerned. Refusing it as "not a flipbook" would be a lie about which
    // part was wrong.
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  if (!/(^|\.)fliphtml5\.com$/i.test(url.hostname)) return null

  const parts = url.pathname.split('/').filter(Boolean)
  // /<uid>/<bookId>[/index.html]
  const cleaned = parts.filter(p => !/\.(html?|php)$/i.test(p))
  if (cleaned.length < 2) return null
  const [uid, bookId] = cleaned.slice(-2)
  if (!uid || !bookId) return null

  return { uid, bookId, base: `https://online.fliphtml5.com/${uid}/${bookId}/` }
}

/**
 * The browser refused the request, rather than the server answering it.
 *
 * The address is kept because it is the one thing that settles the question:
 * open it in a tab, and if the image appears then the file is plainly there
 * and only the cross-origin rule stands between it and this page.
 */
export class BlockedByBrowser extends Error {
  url: string
  constructor(url: string) {
    super('blocked-by-browser')
    this.name = 'BlockedByBrowser'
    this.url = url
  }
}

const fetchBytes = async (url: string, signal?: AbortSignal): Promise<Uint8Array | null> => {
  let res: Response
  try {
    res = await fetch(url, { signal, mode: 'cors', credentials: 'omit' })
  } catch (e) {
    if ((e as any)?.name === 'AbortError') throw e
    // fetch rejects without a status when the same-origin policy stops it;
    // a genuine 404 resolves normally and is handled below
    throw new BlockedByBrowser(url)
  }
  if (!res.ok) return null
  const buf = await res.arrayBuffer()
  return buf.byteLength ? new Uint8Array(buf) : null
}

/**
 * How many pages the publication has, according to its own configuration.
 *
 * The reader loads a small script describing the book. It is not JSON and its
 * shape is not promised, so the count is read with a forgiving pattern and a
 * failure here only means falling back to probing.
 */
async function pageCountFromConfig(base: string, signal?: AbortSignal): Promise<number | null> {
  for (const path of ['javascript/config.js', 'mobile/javascript/config.js']) {
    const bytes = await fetchBytes(base + path, signal).catch(e => {
      if (e instanceof BlockedByBrowser) throw e
      return null
    })
    if (!bytes) continue
    const text = new TextDecoder().decode(bytes)
    const direct = /["']?(?:totalPageCount|TotalPageCount|PageCount)["']?\s*[:=]\s*["']?(\d+)/.exec(text)
    if (direct) {
      const n = Number(direct[1])
      if (n > 0 && n < 5000) return n
    }
    // Otherwise count the page entries the configuration lists
    const entries = text.match(/"n"\s*:\s*\[/g)
    if (entries?.length) return entries.length
  }
  return null
}

/** The image folders FlipHTML5 publishes, best quality first. */
const QUALITIES = ['files/large', 'files/mobile', 'files/page', 'files/thumb']

/**
 * Page image formats, best first.
 *
 * Newer publications ship WebP, which a PDF cannot hold — those are converted
 * before they are bound. Trying only JPEG and PNG made such a book look like
 * it had no pages at all.
 */
const EXTENSIONS = ['jpg', 'jpeg', 'webp', 'png'] as const
type Extension = typeof EXTENSIONS[number]

/** No page answered at any address that was tried. */
export class NoPagesFound extends Error {
  tried: string[]
  constructor(tried: string[]) {
    super('no-pages')
    this.name = 'NoPagesFound'
    this.tried = tried
  }
}

export interface FetchProgress {
  (done: number, total: number | null): void
}

export interface FlipbookPage {
  bytes: Uint8Array
  /** What pdf-lib can embed directly; WebP is converted on the way in. */
  kind: 'jpg' | 'png'
}

/**
 * A WebP (or anything else a PDF cannot hold) re-encoded as a JPEG.
 *
 * The bytes go through an image decode and a canvas, which is the only
 * converter a browser offers. A page that will not decode is skipped rather
 * than failing the whole book.
 */
async function toEmbeddable(bytes: Uint8Array, ext: Extension): Promise<FlipbookPage | null> {
  if (ext === 'jpg' || ext === 'jpeg') return { bytes, kind: 'jpg' }
  if (ext === 'png') return { bytes, kind: 'png' }

  try {
    const blob = new Blob([bytes as unknown as BlobPart])
    const bitmap = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
    bitmap.close?.()
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
    canvas.width = 0
    const b64 = dataUrl.split(',')[1]
    const raw = atob(b64)
    const out = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
    return { bytes: out, kind: 'jpg' }
  } catch {
    return null
  }
}

/** Where page one lives, if it lives anywhere this knows to look. */
async function findPageOne(src: FlipbookSource, signal?: AbortSignal): Promise<{
  folder: string
  ext: Extension
  page: FlipbookPage
  tried: string[]
}> {
  const tried: string[] = []
  for (const quality of QUALITIES) {
    for (const ext of EXTENSIONS) {
      const url = `${src.base}${quality}/1.${ext}`
      tried.push(url)
      const bytes = await fetchBytes(url, signal)
      if (!bytes) continue
      const page = await toEmbeddable(bytes, ext)
      if (page) return { folder: quality, ext, page, tried }
    }
  }
  throw new NoPagesFound(tried)
}

/**
 * Every page of the publication, in order.
 *
 * The page count comes from the book's own configuration when it can be read;
 * otherwise pages are requested one after another until one is missing, which
 * needs no configuration at all.
 */
export async function fetchFlipbookPages(
  src: FlipbookSource,
  onProgress: FetchProgress,
  signal?: AbortSignal,
  limit = 400,
): Promise<FlipbookPage[]> {
  const declared = await pageCountFromConfig(src.base, signal)
  const { folder, ext, page: first } = await findPageOne(src, signal)

  const pages: FlipbookPage[] = [first]
  onProgress(1, declared)

  const total = declared ?? limit
  for (let n = 2; n <= total; n++) {
    const bytes = await fetchBytes(`${src.base}${folder}/${n}.${ext}`, signal)
    // Without a declared count, the first gap is the end of the book
    if (!bytes) { if (!declared) break; else continue }
    const page = await toEmbeddable(bytes, ext)
    if (!page) { if (!declared) break; else continue }
    pages.push(page)
    onProgress(pages.length, declared)
  }
  return pages
}
