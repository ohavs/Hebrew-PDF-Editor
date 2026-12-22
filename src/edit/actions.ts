import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import type { Annotation } from '../store/types'
import type { IconName } from '../ui/Icon'
import { bounds, union } from './geometry'

const doc = useAnnotationsStore.getState

/** What can be done with objects, whichever menu, key or button asks. */
export const ACTIONS = {
  copy: { label: 'העתקה', icon: 'copy', keys: 'Ctrl+C', run: (ids: string[]) => { take(ids) } },
  cut: { label: 'גזירה', icon: 'cut', keys: 'Ctrl+X', run: (ids: string[]) => { take(ids); doc().pushHistory(); ids.forEach(id => doc().deleteAnnotation(id)) } },
  duplicate: { label: 'שכפול', icon: 'dup', keys: 'Ctrl+D', run: (ids: string[]) => { doc().pushHistory(); doc().duplicate(ids) } },
  front: { label: 'הבאה לחזית', icon: 'front', keys: 'Ctrl+Shift+]', run: (ids: string[]) => { doc().pushHistory(); doc().reorder(ids, 'front') } },
  forward: { label: 'שכבה אחת קדימה', icon: 'up', keys: 'Ctrl+]', run: (ids: string[]) => { doc().pushHistory(); doc().reorder(ids, 'forward') } },
  backward: { label: 'שכבה אחת אחורה', icon: 'down2', keys: 'Ctrl+[', run: (ids: string[]) => { doc().pushHistory(); doc().reorder(ids, 'backward') } },
  back: { label: 'שליחה לרקע', icon: 'behind', keys: 'Ctrl+Shift+[', run: (ids: string[]) => { doc().pushHistory(); doc().reorder(ids, 'back') } },
  remove: { label: 'מחיקה', icon: 'trash', keys: 'Delete', run: (ids: string[]) => { doc().remove(ids) } },
} satisfies Record<string, { label: string; icon: IconName; keys: string; run: (ids: string[]) => void }>
export type Action = keyof typeof ACTIONS

// ── Copied objects ──────────────────────────────────────────────────────────
/** How they travel on the clipboard, between two windows of the app too. */
export const CLIP = 'application/x-hebrew-pdf-objects'
let taken: Annotation[] = []
let times = 0

export function take(ids: string[]) {
  taken = doc().annotations.filter(a => ids.includes(a.id))
  times = 0
  return taken
}
export const holdsObjects = () => taken.length > 0

/** Puts copied objects down: around `at`, or a little beside where they came from. */
export function put(page: number, at?: { x: number; y: number }, objects = taken) {
  if (!objects.length) return
  const box = union(objects.map(bounds)), { width = 595, height = 842 } = usePDFStore.getState().pageInfos[page] ?? {}
  times++
  let dx = at ? at.x - box.x - box.width / 2 : 14 * times, dy = at ? at.y - box.y - box.height / 2 : 14 * times
  // Whatever fits on the page lands on the page
  dx = Math.max(-box.x, Math.min(width - box.width - box.x, dx))
  dy = Math.max(-box.y, Math.min(height - box.height - box.y, dy))
  doc().pushHistory()
  doc().paste(objects, page, dx, dy)
  useUIStore.getState().setTool('select')
}
