import { copyPages } from '../utils/copyPages'
import { PDFDocument, PDFPage, degrees } from 'pdf-lib'

export type Range = 'all' | 'first' | 'odd' | 'even'
export interface PrintSetup { copies: number; range: Range; per: 1 | 2 | 4; color: boolean; duplex: boolean; margin: boolean }
export interface Size { width: number; height: number }

const A4 = { width: 595.28, height: 841.89 }
const wide = (s: Size) => s.width > s.height

/** Which pages go on each side of paper, as indexes into the document. */
export function sides(count: number, { range, per }: PrintSetup): number[][] {
  const pages = Array.from({ length: count }, (_, i) => i)
    .filter(i => range === 'all' || (range === 'first' ? i === 0 : range === 'odd' ? i % 2 === 0 : i % 2 === 1))
  return Array.from({ length: Math.ceil(pages.length / per) }, (_, i) => pages.slice(i * per, (i + 1) * per))
}

export const paperCount = (sideCount: number, { copies, duplex }: PrintSetup) => Math.ceil(sideCount / (duplex ? 2 : 1)) * copies

/** Paper lies on its side for one wide page, or for two upright ones. */
export const isWide = (side: number[], sizes: Size[], { per }: PrintSetup) => {
  const first = sizes[side[0]]
  return !!first && (per === 2 ? !wide(first) : wide(first))
}

export interface Composed { bytes: Uint8Array; landscape: boolean }

/**
 * The sides of paper themselves, as a PDF of one copy or of all of them.
 * A printer that takes one direction for the whole job gets wide sides turned
 * upright when they are mixed with upright ones (`turn`).
 */
export async function compose(bytes: Uint8Array, sizes: Size[], setup: PrintSetup, { turn, copies }: { turn: boolean; copies: number }): Promise<Composed> {
  const source = await PDFDocument.load(bytes)
  // Placing a page on another drops its form fields; as plain drawing they stay
  try { source.getForm().flatten({ updateFieldAppearances: false }) } catch (e) { console.warn('form kept as is', e) }
  const out = await PDFDocument.create()
  const all = sides(sizes.length, setup)
  const directions = all.map(s => isWide(s, sizes, setup))
  const mixed = directions.includes(true) && directions.includes(false)
  const margin = setup.margin ? 42 : setup.per > 1 ? 18 : 0
  const plain = setup.per === 1 && !setup.margin

  const copied = plain ? await copyPages(source, out, all.map(s => s[0])) : []
  for (const [i, side] of all.entries()) {
    let page: PDFPage
    if (plain) page = out.addPage(copied[i])
    else {
      const size: [number, number] = directions[i] ? [A4.height, A4.width] : [A4.width, A4.height]
      page = out.addPage(size)
      const columns = setup.per === 1 ? 1 : 2, rows = setup.per === 4 ? 2 : 1, gap = setup.per > 1 ? 14 : 0
      const cell = { width: (size[0] - 2 * margin - gap * (columns - 1)) / columns, height: (size[1] - 2 * margin - gap * (rows - 1)) / rows }
      for (const [at, n] of side.entries()) {
        const from = source.getPage(n)
        // A page with nothing on it has nothing to place
        if (!from.node.Contents()) continue
        const turned = ((from.getRotation().angle % 360) + 360) % 360
        const box = from.getCropBox()
        const placed = await out.embedPage(from, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height })
        const [w, h] = turned % 180 ? [box.height, box.width] : [box.width, box.height]
        const scale = Math.min(cell.width / w, cell.height / h)
        // Read from the right: the first page is on the right
        const x = size[0] - margin - (at % columns) * (cell.width + gap) - cell.width + (cell.width - w * scale) / 2
        const y = size[1] - margin - Math.floor(at / columns) * (cell.height + gap) - cell.height + (cell.height - h * scale) / 2
        // Drawing turns about the page's own corner, so the corner moves
        const corner = { 0: [0, 0], 90: [0, h], 180: [w, h], 270: [w, 0] }[turned] ?? [0, 0]
        page.drawPage(placed, { x: x + corner[0] * scale, y: y + corner[1] * scale, width: box.width * scale, height: box.height * scale, rotate: degrees(-turned) })
      }
    }
    if (turn && mixed && directions[i]) page.setRotation(degrees((page.getRotation().angle + 90) % 360))
  }

  // Later copies draw from the same contents, so ten copies are no larger than one
  const once = out.getPages()
  for (let c = 1; c < copies; c++) {
    if (setup.duplex && once.length % 2) out.addPage([once[0].getWidth(), once[0].getHeight()])
    for (const p of once) {
      const node = p.node.clone(out.context) as typeof p.node
      out.addPage(PDFPage.of(node, out.context.register(node), out))
    }
  }
  return { bytes: await out.save(), landscape: directions.length > 0 && directions.every(Boolean) }
}
