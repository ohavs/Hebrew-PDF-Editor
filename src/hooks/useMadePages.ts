import { useAnnotationsStore, useUIStore } from '../store'
import { nameFor } from '../store/tabs'
import type { Annotation } from '../store/types'
import type { MadePage } from '../layout/editor'
import { usePDF } from './usePDF'

/** Opens pages that were made here as a document of their own, ready to be written in. */
export function useMadePages() {
  const { loadPDF } = usePDF()
  return async (pages: MadePage[], name: string): Promise<boolean> => {
    const { PDFDocument } = await import('pdf-lib'), doc = await PDFDocument.create()
    for (const { width, height } of pages) doc.addPage([width, height])
    // Never in place of the last one that was made, not even when it is the one on the screen
    if (!await loadPDF((await doc.save()).buffer as ArrayBuffer, { name: await nameFor(name), made: true })) return false
    const createdAt = Date.now()
    useAnnotationsStore.setState({
      annotations: pages.flatMap(({ objects }, pageIndex) => objects.map(o => ({ ...o, id: crypto.randomUUID?.() ?? `${pageIndex}-${Math.random()}`, createdAt, pageIndex }) as Annotation)),
      past: [], future: [], selectedIds: [], selectedId: null,
    })
    useUIStore.getState().setTool('edit-text')
    return true
  }
}
