import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import { newSignature, scroller } from '../edit/gestures'
import { useEdit } from '../edit/state'

const MOST = { width: 170, height: 70 }

/** Only the ink: a frame around empty paper is hard to put on a line. */
export async function trimmed(imageData: string): Promise<{ imageData: string; width: number; height: number }> {
  const img = new Image()
  img.src = imageData
  await img.decode()
  const canvas = document.createElement('canvas')
  const w = canvas.width = img.naturalWidth, h = canvas.height = img.naturalHeight
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.drawImage(img, 0, 0)
  const { data } = c.getImageData(0, 0, w, h)
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  if (x1 < 0) return { imageData, width: w, height: h }
  const pad = 2
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad)
  const width = x1 - x0 + 1, height = y1 - y0 + 1
  if (width > w - 6 && height > h - 6) return { imageData, width: w, height: h }
  const cut = document.createElement('canvas')
  cut.width = width
  cut.height = height
  cut.getContext('2d')!.drawImage(canvas, -x0, -y0)
  return { imageData: cut.toDataURL('image/png'), width, height }
}

/**
 * Takes a signature in hand. With a mouse it follows the pointer until it is put
 * down; on a phone it lands in the middle of the screen, ready to be dragged.
 */
export async function placeSignature(source: string) {
  const { imageData, width, height } = await trimmed(source).catch(() => ({ imageData: source, ...MOST }))
  const k = Math.min(MOST.width / width, MOST.height / height)
  const size = { width: width * k, height: height * k }
  const { setTool } = useUIStore.getState()
  useEdit.setState({ placing: { imageData, ...size } })
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) { setTool('signature'); return }

  const { currentPage, zoom, pageInfos } = usePDFStore.getState()
  const info = pageInfos[currentPage] ?? { width: 595, height: 842 }
  const page = document.getElementById(`page-${currentPage}`)?.getBoundingClientRect(), view = scroller()?.getBoundingClientRect()
  const at = page && view
    ? { x: ((view.left + view.right) / 2 - page.left) / zoom, y: ((view.top + view.bottom) / 2 - page.top) / zoom }
    : { x: info.width / 2, y: info.height / 2 }
  const { id: _, createdAt: __, ...a } = newSignature(currentPage, at)!
  const { pushHistory, addAnnotation, select } = useAnnotationsStore.getState()
  pushHistory()
  const id = addAnnotation(a)
  useEdit.setState({ placing: null })
  setTool('select')
  select([id])
}
