import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { ACTIONS, type Action } from '../edit/actions'
import { cancelGesture, openObject, stopTyping } from '../edit/gestures'
import { moved } from '../edit/geometry'
import { useEdit } from '../edit/state'
import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import { toggleBookmark } from '../read/places'
import { turnPage } from '../read/view'
import { step, useSearch } from '../read/find'
import { marked, searchSelected, selectPage, unselect } from '../read/selection'
import type { Annotation, ToolType } from '../store/types'
import { isNative } from '../native/host'
import { pickFor } from '../native/original'
import { useTabs } from '../store/tabs'
import { goToTab, useDocuments } from './useDocuments'
import { useCloseTab } from './useLeave'
import { useDownloadDocument } from './usePageOps'

const TOOLS: Record<string, ToolType> = { KeyV: 'select', KeyT: 'text', KeyH: 'highlight', KeyU: 'underline', KeyD: 'draw', KeyE: 'eraser', KeyS: 'shapes', KeyN: 'stamp', KeyC: 'comment', KeyG: 'signature' }

function nextTab(by: 1 | -1) {
  const { tabs, active } = useTabs.getState(), at = tabs.findIndex(t => t.key === active)
  if (at >= 0 && tabs.length > 1) goToTab(tabs[(at + by + tabs.length) % tabs.length])
}
function pickAnother(use: (f: File) => void) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.pdf,application/pdf' })
  input.onchange = () => { if (input.files![0]) use(input.files![0]) }
  pickFor(input)
}

/** The keys of the editor. Letters go by their place on the keyboard: in Hebrew they are other letters. */
export function useKeyboard() {
  const navigate = useRef(useNavigate())
  const { download } = useDownloadDocument()
  const save = useRef(download)
  save.current = download
  const { openFile } = useDocuments()
  const open = useRef(openFile)
  open.current = openFile
  const close = useRef(useCloseTab())

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = t.tagName === 'TEXTAREA' || t.isContentEditable || (t.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/.test((t as HTMLInputElement).type)) || t.tagName === 'SELECT'
      const { selectedIds, undo, redo, remember, change, select, annotations } = useAnnotationsStore.getState()
      const { pdfDoc, zoom, setZoom, currentPage, setCurrentPage, pageOrder } = usePDFStore.getState()
      const { activeTool, setTool } = useUIStore.getState()
      // What is open above the editor has the keys
      if (document.querySelector('.no-print:not([inert]) > .scrim, .modal-overlay')) return
      const act = (id: Action) => { e.preventDefault(); ACTIONS[id].run(selectedIds) }

      if (e.ctrlKey || e.metaKey) {
        switch (e.code) {
          // In a field these are the field's own
          case 'KeyZ': if (typing) return; e.preventDefault(); e.shiftKey ? redo() : undo(); return
          case 'KeyY': if (typing) return; e.preventDefault(); redo(); return
          case 'KeyA':
            if (typing || !pdfDoc) return
            e.preventDefault()
            setTool('select')
            // What was added, or the words of the page when nothing was
            if (!annotations.some(a => a.pageIndex === currentPage) && selectPage(currentPage)) return
            select(annotations.filter(a => a.pageIndex === currentPage && !(a.type === 'textbox' && a.gone)).map(a => a.id))
            return
          case 'KeyD': if (selectedIds.length && !typing) act('duplicate'); return
          case 'BracketRight': if (selectedIds.length) act(e.shiftKey ? 'front' : 'forward'); return
          case 'BracketLeft': if (selectedIds.length) act(e.shiftKey ? 'back' : 'backward'); return
          case 'Equal': case 'NumpadAdd': e.preventDefault(); setZoom(zoom + 0.1); return
          case 'Minus': case 'NumpadSubtract': e.preventDefault(); setZoom(zoom - 0.1); return
          case 'Digit0': case 'Numpad0': e.preventDefault(); setZoom(1); return
          case 'KeyS': e.preventDefault(); stopTyping(); if (pdfDoc) save.current(); return
          case 'KeyF': e.preventDefault(); if (pdfDoc) searchSelected(); return
          case 'KeyG': if (!useSearch.getState().hits.length) return; e.preventDefault(); step(e.shiftKey ? -1 : 1); return
          case 'KeyO': e.preventDefault(); pickAnother(f => open.current(f, '/editor')); return
          // In a browser these two are the browser's own
          case 'KeyW': if (!isNative) return; e.preventDefault(); { const t = useTabs.getState(), tab = t.tabs.find(x => x.key === t.active); if (tab) close.current(tab) } return
          case 'Tab': e.preventDefault(); nextTab(e.shiftKey ? -1 : 1); return
          case 'KeyP': e.preventDefault(); stopTyping(); if (pdfDoc) navigate.current('/print'); return
        }
        return
      }
      if (e.key === 'F3') { e.preventDefault(); if (useSearch.getState().hits.length) step(e.shiftKey ? -1 : 1); else if (pdfDoc) searchSelected(); return }
      if (e.key === 'Escape') {
        // One thing at a time, the innermost first
        if (cancelGesture()) return
        if (typing) return
        if (selectedIds.length) return select([])
        if (marked()) return unselect()
        if (useEdit.getState().placing) useEdit.setState({ placing: null, over: null })
        if (activeTool !== 'select') setTool('select')
        return
      }
      if (typing || e.altKey) return

      if (selectedIds.length) {
        const by = e.shiftKey ? 10 : 1
        const way = ({ ArrowRight: [by, 0], ArrowLeft: [-by, 0], ArrowDown: [0, by], ArrowUp: [0, -by] } as Record<string, [number, number]>)[e.key]
        if (way) {
          e.preventDefault()
          remember(`arrows ${selectedIds}`)
          change(Object.fromEntries(annotations.filter(a => selectedIds.includes(a.id) && !('quads' in a && a.quads)).map(a => [a.id, moved(a, ...way) as Partial<Annotation>])))
          return
        }
        if (e.key === 'Delete' || e.key === 'Backspace') return act('remove')
        if (e.key === 'Enter' && selectedIds.length === 1) { e.preventDefault(); return openObject(selectedIds[0]) }
      }
      if (t.closest('button, [role=menu], [role=listbox]') && /^(Enter| |Arrow.*)$/.test(e.key)) return
      switch (e.key) {
        case 'ArrowRight': case 'ArrowDown': case 'PageDown': e.preventDefault(); turnPage(1); return
        case 'ArrowLeft': case 'ArrowUp': case 'PageUp': e.preventDefault(); turnPage(-1); return
        case 'Home': e.preventDefault(); setCurrentPage(pageOrder[0] ?? 0); return
        case 'End': e.preventDefault(); setCurrentPage(pageOrder[pageOrder.length - 1] ?? 0); return
        case '+': case '=': setZoom(zoom + 0.1); return
        case '-': setZoom(zoom - 0.1); return
      }
      if (pdfDoc && e.code === 'KeyB' && !e.shiftKey) { toggleBookmark(); return }
      if (pdfDoc && TOOLS[e.code] && !e.shiftKey) setTool(TOOLS[e.code])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
