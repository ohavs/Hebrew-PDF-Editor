import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'

const SIZE = { width: 220, height: 90 }

/** Puts a signature in the middle of what is on screen, ready to be dragged. */
export function placeSignature(imageData: string) {
  const { currentPage, zoom, pageInfos } = usePDFStore.getState()
  const info = pageInfos[currentPage]
  const page = document.getElementById(`page-${currentPage}`)?.getBoundingClientRect()
  const view = document.querySelector('.pdf-scroll-container')?.getBoundingClientRect()
  let x = 80, y = 280
  if (page && view && info) {
    const turned = (info.rotation || 0) % 180 !== 0
    const [w, h] = turned ? [info.height, info.width] : [info.width, info.height]
    x = Math.max(0, (w - SIZE.width) / 2)
    y = Math.max(0, Math.min(h - SIZE.height, ((view.top + view.bottom) / 2 - page.top) / zoom - SIZE.height / 2))
  }
  const { pushHistory, addAnnotation } = useAnnotationsStore.getState()
  pushHistory()
  addAnnotation({ type: 'signature', pageIndex: currentPage, rect: { x, y, ...SIZE }, imageData, rotation: 0 } as Parameters<typeof addAnnotation>[0])
  // Dragging it into place is the next thing anyone does
  useUIStore.getState().setTool('select')
  useUIStore.getState().addToast('החתימה נוספה. גוררים אותה למקום', 'success')
}
