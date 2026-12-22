import React from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useAnnotationsStore, useUIStore, usePick } from '../../store'
import { IconButton } from '../../ui/controls'
import { glide } from '../../ui/motion'
import { PropertiesPanel } from './PropertiesPanel'
import { ObjectActions } from './ObjectActions'

/**
 * Settings of the chosen object or tool. It lies over the canvas rather than
 * beside it: choosing an object must not move the page under the pointer.
 */
export const RightPanel: React.FC = () => {
  const { rightPanelOpen, setRightPanelOpen, activeTool, setTool } = usePick(useUIStore, 'rightPanelOpen', 'setRightPanelOpen', 'activeTool', 'setTool')
  const { selectedId, selectAnnotation } = usePick(useAnnotationsStore, 'selectedId', 'selectAnnotation')
  const needed = activeTool === 'shapes' || activeTool === 'stamp'
  const close = () => { setRightPanelOpen(false); selectAnnotation(null); if (needed) setTool('select') }
  return (
    <AnimatePresence>
      {(rightPanelOpen || !!selectedId || needed) && (
        <m.aside className="props no-print" aria-label="הגדרות"
          initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -40, opacity: 0, transition: { duration: 0.15 } }} transition={glide}>
          <IconButton icon="x" label="סגור פנל" size={18} onClick={close} />
          <ObjectActions />
          <PropertiesPanel />
        </m.aside>
      )}
    </AnimatePresence>
  )
}
