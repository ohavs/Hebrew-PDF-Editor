import React, { useEffect, useRef } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../store'
import type { SidePanel } from '../../store/types'
import { toolById } from '../../tools/catalog'
import { Seg } from '../../ui/controls'
import { computeFitZoom } from '../../utils/fitZoom'
import { Contents } from '../../read/Contents'
import { SearchPanel } from '../../read/Search'
import { ThumbnailPanel } from './ThumbnailPanel'
import { AnnotationsPanel } from './AnnotationsPanel'
import { PDFToolsContent } from '../tools/PDFToolsModal'

/** A page that was seen in its whole width stays so when the room for it gets smaller. */
function useWholePage(width: number, editing: boolean) {
  const was = useRef<number | null>(null)
  useEffect(() => {
    const box = document.querySelector('.pdf-scroll-container'), pages = box?.querySelector('.pdf-pages-container')
    if (!box || !pages) return
    // The options of a tool have their place on the other side
    const taken = () => width + parseFloat(getComputedStyle(pages).paddingLeft)
    if (was.current === null) { was.current = taken(); return }
    // Once both have come to rest
    const later = setTimeout(() => {
      const less = taken() - was.current!
      was.current += less
      if (less <= 0) return
      const over = box.scrollWidth - box.clientWidth, fit = computeFitZoom('width')
      if (fit && over > 0 && over <= less + 1) usePDFStore.getState().setZoom(fit)
    }, 460)
    return () => clearTimeout(later)
  }, [width, editing])
}

/** Beside the document on a PC: its pages, its notes, or the toolbox. While it is read, only when asked for. */
export const LeftPanel: React.FC = () => {
  const { sidePanel, setSidePanel, toolboxOpen, setToolboxOpen, toolboxCategory, searchOpen, editing, sideOpen } = usePick(useUIStore, 'sidePanel', 'setSidePanel', 'toolboxOpen', 'setToolboxOpen', 'toolboxCategory', 'searchOpen', 'editing', 'sideOpen')
  const hasDoc = usePDFStore(s => !!s.pdfDoc), beside = hasDoc && sideOpen[editing ? 'edit' : 'read']
  const width = toolboxOpen ? 380 : searchOpen ? 320 : !beside ? 0 : sidePanel === 'contents' ? 288 : 212
  useWholePage(width, editing)
  return (
    <aside className="left no-print" style={{ width, borderWidth: width ? undefined : 0 }}>
      {toolboxOpen ? <PDFToolsContent onClose={() => setToolboxOpen(false)} initial={toolById(toolboxCategory)?.id} /> : searchOpen ? <SearchPanel /> : beside && (
        <>
          <div style={{ padding: 10 }}>
            <Seg<SidePanel> value={sidePanel ?? 'thumbnails'} onChange={setSidePanel} options={[{ value: 'thumbnails', label: 'דפים' }, { value: 'contents', label: 'תוכן' }, { value: 'annotations', label: 'הערות' }]} />
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {sidePanel === 'annotations' ? <AnnotationsPanel /> : sidePanel === 'contents' ? <Contents /> : <ThumbnailPanel />}
          </div>
        </>
      )}
    </aside>
  )
}
