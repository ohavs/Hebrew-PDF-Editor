import React, { useEffect, useRef } from 'react'
import { format } from 'date-fns'
import { useAnnotationsStore } from '../store'
import type { StickyAnnotation } from '../store/types'
import { useIsMobile } from '../hooks/useIsMobile'
import { Cta, IconButton } from '../ui/controls'
import { Sheet } from '../ui/Sheet'
import { neverWas } from './gestures'
import { useEdit } from './state'

const close = () => useEdit.setState({ note: null })

/** What a comment says: a card by its pin on a PC, a sheet on a phone. */
export const NoteCard: React.FC<{ a: StickyAnnotation; at: { x: number; y: number; pin: number }; width: number }> = ({ a, at, width }) => {
  const phone = useIsMobile()
  const pushed = useRef(useEdit.getState().fresh === a.id), ref = useRef<HTMLTextAreaElement>(null)
  const { change, remove, pushHistory } = useAnnotationsStore.getState()

  useEffect(() => { ref.current?.focus({ preventScroll: true }); ref.current?.setSelectionRange(1e6, 1e6) }, [])
  // One that was opened and left empty was a slip of the hand
  useEffect(() => () => {
    const s = useAnnotationsStore.getState(), now = s.annotations.find(x => x.id === a.id) as StickyAnnotation | undefined
    if (useEdit.getState().fresh !== a.id) return
    useEdit.setState({ fresh: null })
    if (now && !now.content.trim()) neverWas(a.id)
  }, [a.id])

  const text = (
    <textarea ref={ref} aria-label="ההערה" placeholder="מה כתוב בהערה?" dir="auto" value={a.content}
      onChange={e => { if (!pushed.current) { pushed.current = true; pushHistory() } change({ [a.id]: { content: e.target.value } }) }}
      onKeyDown={e => { if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) { e.stopPropagation(); close() } }} />
  )
  const when = <span className="m el">{[a.author, format(a.createdAt, 'dd/MM/yyyy HH:mm')].filter(Boolean).join(' · ')}</span>
  if (phone) return (
    <Sheet open onClose={close} label="הערה">
      <h2>הערה</h2>
      <div className="note big">{text}</div>
      <div className="ln">{when}<IconButton icon="trash" label="מחיקת ההערה" onClick={() => { close(); remove([a.id]) }} /></div>
      <Cta onClick={close}>סיום</Cta>
    </Sheet>
  )
  const W = 264, left = at.x + at.pin + 8 + W < width ? at.x + at.pin + 8 : at.x - W - 8
  return (
    <div data-ui className="note" role="dialog" aria-label="הערה" style={{ left, top: at.y, width: W }}>
      {text}
      <div className="row">{when}<span className="grow" /><IconButton icon="trash" label="מחיקת ההערה" size={18} onClick={() => { close(); remove([a.id]) }} /><IconButton icon="check" label="סיום" size={18} onClick={close} /></div>
    </div>
  )
}
