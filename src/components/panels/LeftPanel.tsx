import React from 'react'
import { useUIStore, usePick } from '../../store'
import type { SidePanel } from '../../store/types'
import { toolById } from '../../tools/catalog'
import { Seg } from '../../ui/controls'
import { ThumbnailPanel } from './ThumbnailPanel'
import { AnnotationsPanel } from './AnnotationsPanel'
import { PDFToolsContent } from '../tools/PDFToolsModal'

/** Beside the document on a PC: its pages, its notes, or the toolbox. */
export const LeftPanel: React.FC = () => {
  const { sidePanel, setSidePanel, toolboxOpen, setToolboxOpen, toolboxCategory } = usePick(useUIStore, 'sidePanel', 'setSidePanel', 'toolboxOpen', 'setToolboxOpen', 'toolboxCategory')
  return (
    <aside className="left no-print" style={{ width: toolboxOpen ? 380 : 212 }}>
      {toolboxOpen ? <PDFToolsContent onClose={() => setToolboxOpen(false)} initial={toolById(toolboxCategory)?.id} /> : (
        <>
          <div style={{ padding: 10 }}>
            <Seg<SidePanel> value={sidePanel ?? 'thumbnails'} onChange={setSidePanel} options={[{ value: 'thumbnails', label: 'דפים' }, { value: 'annotations', label: 'הערות' }]} />
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {sidePanel === 'annotations' ? <AnnotationsPanel /> : <ThumbnailPanel />}
          </div>
        </>
      )}
    </aside>
  )
}
