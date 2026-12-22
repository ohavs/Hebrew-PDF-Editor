import React from 'react'
import { useUIStore, usePick } from '../../store'
import { SettingsBody } from '../../shell/Settings'
import { Sheet } from '../../ui/Sheet'

/** Settings without leaving the document. */
export const SettingsModal: React.FC = () => {
  const { settingsOpen, setSettingsOpen } = usePick(useUIStore, 'settingsOpen', 'setSettingsOpen')
  const close = () => setSettingsOpen(false)
  return (
    <Sheet open={settingsOpen} onClose={close} label="הגדרות">
      <h2>הגדרות</h2>
      <SettingsBody />
      <button type="button" className="pill dark-pill" style={{ minHeight: 50 }} onClick={close}>סגור</button>
    </Sheet>
  )
}
