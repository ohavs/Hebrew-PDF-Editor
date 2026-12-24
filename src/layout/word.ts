import { OPS } from 'pdfjs-dist'
import { writtenIn, type Written } from './document'
import { docxOf } from './docx'
import { shotsOf } from './shots'

/** Whether there is anything to read in it, or only pictures. */
const hasText = (w: Written) => w.flows.some(f => f.items.some(({ block }) => block.kind === 'para' || block.kind === 'table' && block.cells.some(c => c.blocks.length)))

/** A Word file as close as can be to the pages of an open document, or null when there is no text in it. */
export async function wordOf(pdfDoc: any, each?: (page: number) => void): Promise<Uint8Array | null> {
  const written = await writtenIn(pdfDoc, OPS as unknown as Record<string, number>, each)
  if (!hasText(written)) return null
  const shots = await shotsOf(pdfDoc, written, OPS, (width, height) => Object.assign(document.createElement('canvas'), { width, height }), (canvas: HTMLCanvasElement, type) => new Promise((resolve, reject) => canvas.toBlob(b => b ? b.arrayBuffer().then(a => resolve(new Uint8Array(a)), reject) : reject(new Error('no picture')), `image/${type}`, 0.88)))
  return docxOf(written, shots)
}
