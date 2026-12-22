import { loadEditedForRender, renderPageCanvas } from '../components/tools/toolsShared'
import { isAndroid, isNative, printFile, printImages } from '../native/host'
import { compose, type PrintSetup, type Size } from './compose'

const toJpeg = (canvas: HTMLCanvasElement) => new Promise<Blob>((done, fail) =>
  canvas.toBlob(b => b ? done(b) : fail(new Error('a page could not be drawn')), 'image/jpeg', 0.92))

/** Every side as a picture, at `dpi`. */
async function pictures(bytes: Uint8Array, dpi: number, each: (picture: Blob) => Promise<void>) {
  const doc = await loadEditedForRender(async () => bytes)
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const canvas = await renderPageCanvas(doc, n, dpi / 72)
      const picture = await toJpeg(canvas)
      canvas.width = 0
      await each(picture)
    }
  } finally { doc.destroy() }
}

/** Send to the chosen printer, or open the system's own printing screen. */
export async function sendToPrinter(bytes: Uint8Array, name: string, sizes: Size[], setup: PrintSetup, printer: string | null): Promise<void> {
  if (isAndroid) {
    const sheets = await compose(bytes, sizes, setup, { turn: true, copies: setup.copies })
    await printFile(new Blob([sheets.bytes as BlobPart]), name, { color: setup.color, duplex: setup.duplex, landscape: sheets.landscape })
  } else if (isNative && printer) {
    // The printer takes a direction for each side, and does the copies itself
    const sheets = await compose(bytes, sizes, setup, { turn: false, copies: 1 })
    const all: Blob[] = []
    await pictures(sheets.bytes, 300, async p => { all.push(p) })
    await printImages(all, { printer, title: name, copies: setup.copies, color: setup.color, duplex: setup.duplex })
  } else {
    const sheets = await compose(bytes, sizes, setup, { turn: true, copies: 1 })
    await throughBrowser(sheets.bytes, sheets.landscape, setup)
  }
}

/** One picture to a sheet, in the browser's printing window. */
async function throughBrowser(bytes: Uint8Array, landscape: boolean, { copies, color, duplex }: PrintSetup) {
  const sheets = document.createElement('div')
  sheets.id = 'print-sheets'
  if (!color) sheets.className = 'gray'
  const page = document.createElement('style')
  page.textContent = `@page { size: ${landscape ? 'landscape' : 'portrait'}; margin: 0 }`
  const urls: string[] = []
  const cleanUp = () => { sheets.remove(); page.remove(); urls.forEach(u => URL.revokeObjectURL(u)) }
  try {
    await pictures(bytes, 200, async picture => {
      const img = new Image()
      img.src = URL.createObjectURL(picture)
      urls.push(img.src)
      await img.decode()
    })
    for (let c = 0; c < copies; c++) {
      if (c && duplex && urls.length % 2) sheets.append(document.createElement('div'))
      for (const url of urls) { const img = new Image(); img.src = url; sheets.append(img) }
    }
    await Promise.all([...sheets.querySelectorAll('img')].map(i => i.decode()))
  } catch (e) { cleanUp(); throw e }
  document.head.append(page)
  document.body.append(sheets)
  window.addEventListener('afterprint', cleanUp, { once: true })
  window.print()
}
