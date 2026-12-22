import React from 'react'
import { useUIStore, usePick } from '../../store'
import { toolById } from '../../tools/catalog'
import { Sheet } from '../../ui/Sheet'
import { PDFToolsContent } from './PDFToolsModal'

/** The toolbox on a phone, over the document. */
export const PDFToolsMobileSheet: React.FC = () => {
  const { toolboxOpen, setToolboxOpen, toolboxCategory } = usePick(useUIStore, 'toolboxOpen', 'setToolboxOpen', 'toolboxCategory')
  const close = () => setToolboxOpen(false)
  return (
    <Sheet open={toolboxOpen} onClose={close} label="כלי PDF">
      <div style={{ margin: '0 -16px -24px', minHeight: 0 }}><PDFToolsContent onClose={close} initial={toolById(toolboxCategory)?.id} /></div>
    </Sheet>
  )
}
