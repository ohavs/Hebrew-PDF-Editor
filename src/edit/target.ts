import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAnnotationsStore, useUIStore } from '../store'
import type { Annotation, ToolType } from '../store/types'
import { bounds, moved, union } from './geometry'
import { STYLES, type Styles } from './styles'

export type Kind = keyof Styles | 'image' | 'signature' | 'sticky' | 'mixed'

const OF_TOOL: Partial<Record<ToolType, Kind>> = {
  text: 'textbox', highlight: 'mark', underline: 'underline', strikethrough: 'strikethrough', draw: 'draw', eraser: 'eraser', shapes: 'shape', redact: 'redact', stamp: 'stamp',
}
const kindOf = (a: Annotation): Kind => a.type === 'highlight' ? 'mark' : a.type === 'shape' && a.redact ? 'redact' : a.type
// Of a text box, its lettering goes on to the next one; its frame and colour do not
const LETTERING = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'textDecoration', 'color', 'align', 'direction', 'lineHeight']

export interface Target {
  /** What the options are about: the selected objects, or else what the tool will make */
  kind: Kind | null
  objects: Annotation[]
  value: Record<string, any>
  set: (patch: Record<string, unknown>) => void
}

export function useTarget(): Target {
  const tool = useUIStore(s => s.activeTool)
  const styles = useUIStore(s => s.styles)
  const objects = useAnnotationsStore(useShallow(s => s.selectedIds.length ? s.annotations.filter(a => s.selectedIds.includes(a.id)) : []))
  return useMemo(() => {
    const kinds = new Set(objects.map(kindOf))
    const kind = objects.length ? (kinds.size === 1 ? [...kinds][0] : 'mixed') : OF_TOOL[tool] ?? null
    const value: Record<string, any> = objects[0] ?? (kind && styles[kind as keyof Styles]) ?? {}
    const set = (patch: Record<string, unknown>) => {
      const { remember, change, selectedIds } = useAnnotationsStore.getState()
      if (objects.length) {
        remember(`${selectedIds} ${Object.keys(patch)}`)
        change(Object.fromEntries(objects.map(a => [a.id, patch as Partial<Annotation>])))
      }
      if (kind && kind in STYLES) {
        const keep = Object.fromEntries(Object.entries(patch).filter(([k]) => k in STYLES[kind as keyof Styles] && (!objects.length || kind !== 'textbox' || LETTERING.includes(k))))
        if (Object.keys(keep).length) useUIStore.getState().setStyle(kind as keyof Styles, keep)
      }
    }
    return { kind, objects, value, set }
  }, [tool, styles, objects])
}

/** Lines up several objects by one of their sides, or by their middles. */
export function lineUp(objects: Annotation[], how: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') {
  const { change, pushHistory } = useAnnotationsStore.getState()
  const all = union(objects.map(bounds))
  pushHistory()
  change(Object.fromEntries(objects.map(a => {
    const b = bounds(a)
    const dx = how === 'left' ? all.x - b.x : how === 'right' ? all.x + all.width - b.x - b.width : how === 'center' ? all.x + all.width / 2 - b.x - b.width / 2 : 0
    const dy = how === 'top' ? all.y - b.y : how === 'bottom' ? all.y + all.height - b.y - b.height : how === 'middle' ? all.y + all.height / 2 - b.y - b.height / 2 : 0
    return [a.id, moved(a, dx, dy)]
  })))
}
