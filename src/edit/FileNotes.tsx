import React, { useEffect, useState } from 'react'
import { usePDFStore, useUIStore } from '../store'
import { markLabel, pageMarks, type DocumentMark } from '../utils/documentMarks'
import { Popover } from '../ui/Popover'

/** What others wrote on the page before it came here: pressing a comment, or a mark that has one, shows what it says. */
export const FileNotes: React.FC<{ pageIndex: number; zoom: number }> = ({ pageIndex, zoom }) => {
  const pdfDoc = usePDFStore(s => s.pdfDoc)
  const rotation = usePDFStore(s => s.pageInfos[pageIndex]?.rotation ?? 0)
  const open = useUIStore(s => s.activeTool === 'select')
  const [notes, setNotes] = useState<DocumentMark[]>([])
  const [shown, setShown] = useState<{ note: DocumentMark; el: HTMLElement } | null>(null)
  useEffect(() => {
    let live = true
    setNotes([])
    pageMarks(pdfDoc, pageIndex).then(all => { if (live) setNotes(all.filter(m => m.says && !['FreeText', 'Stamp', 'Watermark'].includes(m.subtype))) }).catch(() => {})
    return () => { live = false }
  }, [pdfDoc, pageIndex])
  // Their places are those of the page before it was turned
  if (!notes.length || !open || rotation % 360) return null
  return (
    <>
      {notes.map(n => {
        const w = Math.max(24, n.rect.width * zoom), h = Math.max(24, n.rect.height * zoom)
        return <button key={n.ref} type="button" data-ui className="filenote" aria-label={`${markLabel(n)}: ${n.says}`}
          style={{ left: (n.rect.x + n.rect.width / 2) * zoom - w / 2, top: (n.rect.y + n.rect.height / 2) * zoom - h / 2, width: w, height: h }}
          onClick={e => setShown(s => s ? null : { note: n, el: e.currentTarget })} />
      })}
      {shown && (
        <Popover anchor={shown.el} onClose={() => setShown(null)} label="הערה שהגיעה עם הקובץ">
          <div className="said"><p dir="auto">{shown.note.says}</p><span className="m">{[shown.note.author, markLabel(shown.note)].filter(Boolean).join(' · ')}</span></div>
        </Popover>
      )}
    </>
  )
}
