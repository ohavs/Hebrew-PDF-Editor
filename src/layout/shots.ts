import type { Written } from './document'
import type { Shot } from './docx'
import type { Block, Picture } from './page'
import { drawLevel, type CanvasOf } from './scanned'

/** Whether a picture is made of few colours, as a drawing is and a photograph is not. */
function isDrawing(d: Uint8ClampedArray): boolean {
  const seen = new Set<number>(), step = Math.max(1, Math.floor(d.length / 4 / 6000)) * 4
  for (let i = 0; i < d.length; i += step) { seen.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3); if (seen.size > 260) return false }
  return true
}

/** The pictures of a file, cut out of its pages as they are drawn. */
export async function shotsOf(pdfDoc: any, doc: Written, OPS: Record<string, number>, canvasOf: CanvasOf, bytesOf: (canvas: any, type: 'png' | 'jpeg') => Promise<Uint8Array>): Promise<Map<Block, Shot>> {
  const texts = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText])
  const paints = new Set([OPS.constructPath, OPS.shadingFill, OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintSolidColorImageMask, OPS.paintImageMaskXObjectGroup, OPS.paintImageMaskXObjectRepeat, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObjectGroup])
  const out = new Map<Block, Shot>(), pages = new Map<number, Picture[]>()
  const add = (n: number, p: Picture) => p.said || pages.set(n, [...pages.get(n) ?? [], p])
  for (const f of doc.flows) for (const { block: b, page } of f.items) if (b.kind === 'picture') add(page, b); else if (b.kind === 'table') for (const c of b.cells) for (const p of c.pictures ?? []) add(p.page ?? page, p)
  for (const [n, own] of pages) {
    const page = await pdfDoc.getPage(n + 1), rotation = ((page.rotate || 0) + (doc.pages[n].turn ?? 0)) % 360
    // What is behind text is drawn without it
    const ops: number[] = own.some(p => p.beside === 'back') ? (await page.getOperatorList({ intent: 'print' })).fnArray : []
    for (const p of own) {
      // Fine enough to print, and not more than a big picture needs
      const lean = doc.pages[n].lean, scale = Math.min(3, 2400 / Math.max(p.rect.width, p.rect.height))
      if (lean !== undefined) {
        // A piece of a scan, turned level as the text beside it is
        const { canvas, ctx } = await drawLevel(page, rotation, lean, scale, { ...p.rect, x: p.rect.x - (p.shift ?? 0) }, canvasOf), type = isDrawing(ctx.getImageData(0, 0, canvas.width, canvas.height).data) ? 'png' : 'jpeg'
        out.set(p, { bytes: await bytesOf(canvas, type), type })
        canvas.width = canvas.height = 0
        continue
      }
      const width = Math.max(1, Math.round(p.rect.width * scale)), height = Math.max(1, Math.round(p.rect.height * scale)), canvas = canvasOf(width, height), ctx = canvas.getContext('2d')
      if (!p.only) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height) }
      const kept = p.only && new Set(p.only), shown = kept ? (i: number) => kept.has(i) || !texts.has(ops[i]) && !paints.has(ops[i]) : (i: number) => !texts.has(ops[i])
      // One that cannot be drawn is left out, and the rest is written all the same
      try { await page.render({ canvasContext: ctx, canvas, viewport: page.getViewport({ scale, rotation, offsetX: -(p.rect.x - (p.shift ?? 0)) * scale, offsetY: -p.rect.y * scale }), intent: 'print', ...p.beside === 'back' ? { operationsFilter: shown } : {}, ...kept ? { background: 'rgba(0,0,0,0)' } : {} }).promise } catch (e) { console.warn('A picture could not be drawn', e); continue }
      const type = kept || isDrawing(ctx.getImageData(0, 0, width, height).data) ? 'png' : 'jpeg'
      out.set(p, { bytes: await bytesOf(canvas, type), type })
      canvas.width = canvas.height = 0
    }
    page.cleanup?.()
  }
  return out
}
