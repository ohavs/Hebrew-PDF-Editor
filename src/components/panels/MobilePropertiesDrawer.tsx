import React, { useEffect } from 'react'
import { useUIStore } from '../../store'
import { Sheet } from '../../ui/Sheet'
import { PropertiesPanel } from './PropertiesPanel'
import { ObjectActions } from './ObjectActions'

/** All the settings of a tool, or of the chosen object, on a phone. */
export const MobilePropertiesDrawer: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const activeTool = useUIStore(s => s.activeTool)
  // What was open belonged to the previous tool
  useEffect(onClose, [activeTool]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet open={open} onClose={onClose} label="הגדרות כלי">
      <div className="sheet-card"><ObjectActions /><PropertiesPanel /></div>
    </Sheet>
  )
}
