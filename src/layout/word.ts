import { OPS } from 'pdfjs-dist'
import { writtenIn, type Written } from './document'
import { docxOf } from './docx'
import { familyOf, isHome } from './fonts'
import { shotsOf } from './shots'

/** Whether there is anything to read in it, or only pictures. */
export const hasText = (w: Written) => w.flows.some(f => f.items.some(({ block }) => block.kind === 'para' || (block.kind === 'table' ? block.cells.some(c => c.blocks.length || c.turned) : !!block.said)))

/** The typefaces of the file that Word has, or this device. Any other is written in one that Word has, as wide as it was. */
export async function known(w: Written): Promise<(family: string) => boolean> {
  const here = new Set<string>()
  await Promise.all([...new Set([...w.letters.keys()].map(name => familyOf(name)))].filter(f => !isHome(f)).map(f => new FontFace('here', `local("${f.replace(/["\\]/g, '')}")`).load().then(() => here.add(f), () => {})))
  return family => isHome(family) || here.has(family)
}

export const newCanvas = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height })

/** A Word file as close as can be to the pages of an open document, or null when there is no text in it. */
export async function wordOf(pdfDoc: any, each?: (page: number) => void): Promise<Uint8Array | null> {
  const written = await writtenIn(pdfDoc, OPS as unknown as Record<string, number>, each, newCanvas)
  if (!hasText(written)) return null
  const shots = await shotsOf(pdfDoc, written, OPS, newCanvas, (canvas: HTMLCanvasElement, type) => new Promise((resolve, reject) => canvas.toBlob(b => b ? b.arrayBuffer().then(a => resolve(new Uint8Array(a)), reject) : reject(new Error('no picture')), `image/${type}`, 0.88)))
  return docxOf(written, shots, await known(written))
}
