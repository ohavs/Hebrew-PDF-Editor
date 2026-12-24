import type { Written } from './document'
import type { Shot } from './docx'
import type { Block, Picture } from './page'

/** Whether a picture is made of few colours, as a drawing is and a photograph is not. */
function isDrawing(d: Uint8ClampedArray): boolean {
  const seen = new Set<number>(), step = Math.max(1, Math.floor(d.length / 4 / 6000)) * 4
  for (let i = 0; i < d.length; i += step) { seen.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3); if (seen.size > 260) return false }
  return true
}

/** The pictures of a file, cut out of its pages as they are drawn. */
export async function shotsOf(pdfDoc: any, doc: Written, canvasOf: (width: number, height: number) => any, bytesOf: (canvas: any, type: 'png' | 'jpeg') => Promise<Uint8Array>): Promise<Map<Block, Shot>> {
  const out = new Map<Block, Shot>(), pages = new Map<number, Picture[]>()
  for (const f of doc.flows) for (const i of f.items) if (i.block.kind === 'picture') pages.set(i.page, [...pages.get(i.page) ?? [], i.block])
  for (const [n, own] of pages) {
    const page = await pdfDoc.getPage(n + 1)
    for (const p of own) {
      // Fine enough to print, and not more than a big picture needs
      const scale = Math.min(3, 2400 / Math.max(p.rect.width, p.rect.height)), width = Math.max(1, Math.round(p.rect.width * scale)), height = Math.max(1, Math.round(p.rect.height * scale)), canvas = canvasOf(width, height), ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      await page.render({ canvasContext: ctx, canvas, viewport: page.getViewport({ scale, offsetX: -p.rect.x * scale, offsetY: -p.rect.y * scale }), intent: 'print' }).promise
      const type = isDrawing(ctx.getImageData(0, 0, width, height).data) ? 'png' : 'jpeg'
      out.set(p, { bytes: await bytesOf(canvas, type), type })
      canvas.width = canvas.height = 0
    }
    page.cleanup?.()
  }
  return out
}
