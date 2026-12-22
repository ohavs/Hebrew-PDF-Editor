import React from 'react'
import { useAnnotationsStore, useUIStore } from '../store'
import { IconButton } from '../ui/controls'
import { ACTIONS } from './actions'
import { ColorDot, keepCaret, SizePick } from './fields'
import { openObject } from './gestures'
import { INKS, MARKERS, PAPERS } from './styles'
import { useTarget } from './target'

/** The few things done most often with what is selected, right beside it. */
export const QuickBar: React.FC = () => {
  const { kind, objects, value: v, set } = useTarget()
  const ids = useAnnotationsStore(s => s.selectedIds)
  const panel = useUIStore(s => s.rightPanelOpen), setPanel = useUIStore(s => s.setRightPanelOpen)
  if (!kind || !objects.length) return null
  const color = kind === 'textbox' ? { label: 'צבע הטקסט', colors: INKS, key: 'color' }
    : kind === 'mark' || kind === 'sticky' ? { label: 'צבע', colors: MARKERS, key: 'color' }
    : kind === 'shape' ? { label: 'צבע הקו', colors: INKS, key: 'strokeColor' }
    : kind === 'draw' || kind === 'stamp' || kind === 'underline' || kind === 'strikethrough' ? { label: 'צבע', colors: INKS, key: 'color' } : null
  return (
    <div className="quick" role="toolbar" aria-label="פעולות על הבחירה" {...keepCaret}>
      {kind === 'textbox' && objects.length === 1 && <IconButton icon="edit" label="עריכת הטקסט" size={20} onClick={() => openObject(ids[0])} />}
      {kind === 'textbox' && <SizePick value={v.fontSize} onChange={fontSize => set({ fontSize })} />}
      {color && <ColorDot label={color.label} colors={color.colors} value={v[color.key]} onChange={c => set({ [color.key]: c })} />}
      {kind === 'shape' && v.shape !== 'line' && v.shape !== 'arrow' && <ColorDot label="מילוי" colors={PAPERS} value={v.fillColor} none="בלי מילוי" onChange={fillColor => set({ fillColor })} />}
      <IconButton icon="dup" label={ACTIONS.duplicate.label} size={20} onClick={() => ACTIONS.duplicate.run(ids)} />
      <IconButton icon="trash" label={ACTIONS.remove.label} size={20} onClick={() => ACTIONS.remove.run(ids)} />
      {!panel && <IconButton icon="sliders" label="כל ההגדרות" size={20} onClick={() => setPanel(true)} />}
    </div>
  )
}
