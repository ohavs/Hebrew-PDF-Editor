import { withPages } from './copyPages'
import { eraseUnder } from './eraseUnder'
import { useLibrary } from '../store/library'
import { PDFDocument, StandardFonts, rgb, degrees, type PDFPage } from 'pdf-lib'
import { bakeObjects } from '../edit/bake'
import { writeAnswers } from '../forms/write'
import type { Annotation, FormField, PageInfo, Rect, Point } from '../store/types'
import type { PageNumberSettings } from '../store'
import { stampConfig, stampText, stampApplies, stampPosition, needsHebrewFont } from './pageStamp'
import { useUIStore } from '../store'
import { isAndroid, isNative, saveToDownloads, shareFile } from '../native/host'
import { rasterizeStampText } from './textRaster'

export interface ExportDecorations {
  watermark?: {
    text: string
    fontSize: number
    opacity: number
    dx: number
    dy: number
  } | null
  pageNumbers?: PageNumberSettings | null
}

/** Rasterize the watermark text (Hebrew-safe) as a square diagonal tile. */
function rasterizeWatermark(text: string, fontSize: number): { dataUrl: string; side: number } {
  const canvas = document.createElement('canvas')
  const S = 2
  canvas.width = 800 * S
  canvas.height = 800 * S
  const ctx = canvas.getContext('2d')!
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(-Math.PI / 4)
  let fs = fontSize
  ctx.font = `bold ${fs * S}px Heebo, Arial`
  while (fs > 20 && ctx.measureText(text).width > 1050 * S) {
    fs -= 5
    ctx.font = `bold ${fs * S}px Heebo, Arial`
  }
  ctx.fillStyle = 'rgba(0,0,0,1)'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 0, 0)
  return { dataUrl: canvas.toDataURL('image/png'), side: 800 }
}

function hexToRgb(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  return [r, g, b]
}

/**
 * Coordinate mapping between display space and PDF page content space.
 *
 * Annotations are stored in natural display coordinates: CSS pixels at
 * zoom 1, origin top-left, on the page as DISPLAYED (i.e. after any
 * /Rotate). At scale 1 a pdf.js CSS pixel equals one PDF point, so no
 * scaling is needed: only the axis flip and, for rotated pages, the
 * inverse of the display rotation.
 *
 * R = total display rotation (intrinsic /Rotate + in-app delta), 0/90/180/270.
 * box = the part of the page that is shown. It does not have to start at 0,0.
 */
export function pageMapper(R: number, box: Rect) {
  const rot = ((R % 360) + 360) % 360
  const { x: X, y: Y, width: W, height: H } = box
  const point = (p: Point): Point => {
    switch (rot) {
      case 90:  return { x: X + p.y, y: Y + p.x }
      case 180: return { x: X + W - p.x, y: Y + p.y }
      case 270: return { x: X + W - p.y, y: Y + H - p.x }
      default:  return { x: X + p.x, y: Y + H - p.y }
    }
  }
  return {
    turn: rot,
    /** Map a display point (y down) to page space (y up). */
    point,
    /**
     * Anchor + rotation for drawing an image so that it fills the display
     * rect upright in the rotated view. pdf-lib rotates around the anchor.
     */
    imagePlacement(r: Rect): { x: number; y: number; width: number; height: number; rotate: number } {
      return { ...point({ x: r.x, y: r.y + r.height }), width: r.width, height: r.height, rotate: rot }
    },
  }
}

/** The part of the page that readers show: its crop box, within the paper. */
export function shown(page: PDFPage): Rect {
  const m = page.getMediaBox(), c = page.getCropBox()
  const x = Math.max(m.x, c.x), y = Math.max(m.y, c.y)
  const width = Math.min(m.x + m.width, c.x + c.width) - x, height = Math.min(m.y + m.height, c.y + c.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : m
}

async function embedDataUrl(pdfDoc: PDFDocument, dataUrl: string) {
  const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]), c => c.charCodeAt(0))
  return dataUrl.includes('image/png') ? pdfDoc.embedPng(bytes) : pdfDoc.embedJpg(bytes)
}

/**
 * Bake annotations + form values into the PDF, apply per-page rotations,
 * then rebuild the document in display order.
 */
export async function embedAnnotationsIntoPdf(
  pdfBytes: Uint8Array,
  annotations: Annotation[],
  formFields: FormField[],
  pageInfos: PageInfo[],
  pageOrder: number[],
  decorations?: ExportDecorations,
  /** For taking the text out: covered pages stay as they are. Never for a file that is given to anyone. */
  keepText = false,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(pdfBytes)
  const pages = pdfDoc.getPages()

  // Per-page display rotation = intrinsic /Rotate + in-app delta
  const totalRotation = (idx: number) =>
    (((pages[idx].getRotation().angle + (pageInfos[idx]?.rotation || 0)) % 360) + 360) % 360

  let failed = 0
  for (const [idx, page] of pages.entries()) {
    const own = annotations.filter(a => a.pageIndex === idx)
    if (own.length) failed += await bakeObjects(pdfDoc, page, pageMapper(totalRotation(idx), shown(page)), own)
  }
  // One choice for all covers, the one that is on the screen now
  const covers = new Map<number, Rect[]>(), { erase } = useUIStore.getState().styles.redact
  if (erase && !keepText) for (const a of annotations) if (a.type === 'shape' && a.redact && pages[a.pageIndex] && (!pageOrder.length || pageOrder.includes(a.pageIndex))) {
    const { point } = pageMapper(totalRotation(a.pageIndex), shown(pages[a.pageIndex])), p = point(a.rect), q = point({ x: a.rect.x + a.rect.width, y: a.rect.y + a.rect.height })
    covers.set(a.pageIndex, [...covers.get(a.pageIndex) ?? [], { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(p.x - q.x), height: Math.abs(p.y - q.y) }])
  }
  if (failed) useUIStore.getState().addToast(failed === 1 ? 'משהו אחד שהוספת לא נכנס לקובץ' : `${failed} דברים שהוספת לא נכנסו לקובץ`, 'error')

  if (formFields.length) {
    const lost = await writeAnswers(pdfDoc, formFields, pages, idx => pageMapper(totalRotation(idx), shown(pages[idx])))
    if (lost) useUIStore.getState().addToast(lost === 1 ? 'תשובה אחת בטופס לא נכנסה לקובץ' : `${lost} תשובות בטופס לא נכנסו לקובץ`, 'error')
  }

  // Live decorations — watermark + page numbers on every page
  if (decorations?.watermark?.text?.trim()) {
    const wm = decorations.watermark
    try {
      const raster = rasterizeWatermark(wm.text, wm.fontSize)
      const img = await embedDataUrl(pdfDoc, raster.dataUrl)
      pages.forEach((page, idx) => {
        const box = shown(page), { width: W, height: H } = box
        const R = totalRotation(idx)
        const [dw, dh] = R % 180 === 90 ? [H, W] : [W, H]
        const side = Math.min(dw, dh) * 0.8
        const displayRect: Rect = {
          x: (dw - side) / 2 + wm.dx,
          y: (dh - side) / 2 + wm.dy,
          width: side, height: side,
        }
        const map = pageMapper(R, box)
        const place = map.imagePlacement(displayRect)
        page.drawImage(img, { ...place, rotate: degrees(place.rotate), opacity: wm.opacity })
      })
    } catch (e) { console.error('watermark export failed', e) }
  }

  if (decorations?.pageNumbers) {
    const pn = decorations.pageNumbers
    try {
      const cfg = stampConfig(pn)
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
      const total = pageOrder.length || pages.length
      const now = new Date()

      for (const [idx, page] of pages.entries()) {
        const box = shown(page), { width: W, height: H } = box
        const R = totalRotation(idx)
        const [dw, dh] = R % 180 === 90 ? [H, W] : [W, H]
        // Number by DISPLAY position so it matches what the user sees
        const displayPos = pageOrder.length ? pageOrder.indexOf(idx) : idx
        if (displayPos < 0) continue
        if (!stampApplies(pn, displayPos, total)) continue

        const label = stampText(pn, displayPos, total, now)
        if (!label.trim()) continue
        const map = pageMapper(R, box)

        if (needsHebrewFont(label)) {
          // A built-in font cannot encode Hebrew, so the text is drawn the
          // same way every other Hebrew string in this app is: as artwork
          const tile = rasterizeStampText(label, cfg.fontSize, cfg.color, cfg.bold, cfg.fontFamily)
          const at = stampPosition(pn, dw, dh, tile.width)
          const place = map.imagePlacement({
            x: at.x, y: at.y - cfg.fontSize, width: tile.width, height: tile.height,
          })
          const img = await pdfDoc.embedPng(tile.dataUrl)
          page.drawImage(img, {
            x: place.x, y: place.y, width: place.width, height: place.height,
            rotate: degrees(place.rotate),
          })
          continue
        }

        const textW = font.widthOfTextAtSize(label, cfg.fontSize)
        const at = stampPosition(pn, dw, dh, textW)
        const place = map.imagePlacement({
          x: at.x, y: at.y - cfg.fontSize, width: textW, height: cfg.fontSize,
        })
        const [r, g, b] = hexToRgb(cfg.color)
        page.drawText(label, {
          x: place.x, y: place.y + 2,
          size: cfg.fontSize, font, color: rgb(r, g, b),
          rotate: degrees(place.rotate),
        })
      }
    } catch (e) { console.error('page numbers export failed', e) }
  }

  // Bake in-app page rotations so viewers show what the user saw
  pages.forEach((page, idx) => {
    const delta = pageInfos[idx]?.rotation || 0
    if (delta) page.setRotation(degrees(totalRotation(idx)))
  })

  // Last, with everything on the page. If it fails there is no file, rather than one that still says what was covered
  if (covers.size) await eraseUnder(pdfDoc, covers, shown)

  // Apply display order — rebuild if the order isn't the identity
  const isIdentity = pageOrder.length === 0 || pageOrder.every((n, i) => n === i)
  if (isIdentity) return pdfDoc.save()

  return (await withPages(pdfDoc, pageOrder.filter(n => n >= 0 && n < pages.length))).save()
}

export async function downloadBlob(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
  await triggerDownload(blob, filename)
}

/** Settles once the file is saved in the app; in a browser, once it is handed over. */
export async function triggerDownload(blob: Blob, filename: string) {
  if (isNative) {
    // A browser shows where a download went; here nothing else would. Several
    // files in a row (split, pages as images) share one message.
    const where = 'נשמר בתיקיית ההורדות: '
    const saved = await saveToDownloads(blob, filename)
    if (useLibrary.getState().finished(blob, saved)) return
    const { toasts, removeToast, addToast } = useUIStore.getState()
    toasts.filter(t => t.message.startsWith(where)).forEach(t => removeToast(t.id))
    addToast(where + saved, 'success')
    return
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  useLibrary.getState().finished(blob, filename)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Share via the native share sheet when available; falls back to download. */
export async function shareOrDownload(bytes: Uint8Array, filename: string): Promise<'shared' | 'downloaded'> {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
  if (isAndroid) {
    await shareFile(blob, filename)
    return 'shared'
  }
  const file = new File([blob], filename, { type: 'application/pdf' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename })
      return 'shared'
    } catch (e: any) {
      if (e?.name === 'AbortError') return 'shared' // user cancelled the sheet
    }
  }
  await triggerDownload(blob, filename)
  return 'downloaded'
}
