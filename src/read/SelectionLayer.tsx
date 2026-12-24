import React, { memo, useEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { usePDFStore, useUIStore } from '../store'
import { useIsMobile } from '../hooks/useIsMobile'
import { Beside } from '../edit/Beside'
import { linkSelected } from '../edit/link'
import { readText } from '../edit/pageText'
import { useEdit } from '../edit/state'
import { IconButton } from '../ui/controls'
import { copySelected, gripsOn, markSelected, searchSelected, unselect, useSelected } from './selection'

/** The words of a page that are marked, and what can be done with them. */
export const SelectionLayer = memo<{ pageIndex: number; width: number; height: number; zoom: number }>(({ pageIndex, width, height, zoom }) => {
  const pdfDoc = usePDFStore(s => s.pdfDoc), texts = usePDFStore(s => s.texts)
  const turn = usePDFStore(s => s.pageInfos[pageIndex]?.rotation ?? 0)
  const reading = useUIStore(s => s.activeTool === 'select')
  // The drawing of the page comes first, and then its words
  useEffect(() => {
    if (!reading || !pdfDoc) return
    const wait = setTimeout(() => readText(pdfDoc, pageIndex), 150)
    return () => clearTimeout(wait)
  }, [pdfDoc, texts, pageIndex, turn, reading])

  const boxes = useSelected(s => s.spans.find(p => p.page === pageIndex)?.boxes)
  const ends = useSelected(useShallow(s => boxes ? { from: s.from, to: s.to, grips: s.grips, last: s.spans[s.spans.length - 1].page === pageIndex } : null))
  const busy = useEdit(s => s.busy), phone = useIsMobile()
  if (!boxes || !ends) return null
  return (
    <>
      <div className="layer selected-text" style={{ width, height, transform: `scale(${zoom})`, zIndex: 6 }}>
        {boxes.map((r, i) => <i key={i} className="obj" style={{ left: r.x, top: r.y, width: r.width, height: r.height }} />)}
      </div>
      <div className="above" style={{ width: width * zoom, height: 0 }}>
        {ends.grips && gripsOn(pageIndex, ends).map(g => <span key={g.end} className="text-pin" data-left={g.left || undefined} data-grip={g.end} style={{ left: g.x * zoom, top: g.y * zoom }} />)}
        {!phone && !busy && ends.last && (
          <Beside box={boxes[boxes.length - 1]} zoom={zoom} width={width * zoom} below={ends.grips ? 34 : 10} under>
            <div className="quick" role="toolbar" aria-label="פעולות על הטקסט"><SelectionActions /></div>
          </Beside>
        )}
      </div>
    </>
  )
})

export const SelectionActions: React.FC<{ close?: boolean }> = ({ close }) => (
  <>
    <IconButton icon="copy" label="העתקת הטקסט" size={20} onClick={copySelected} />
    <IconButton icon="mark" label="הדגשת הטקסט" size={20} onClick={() => markSelected('highlight')} />
    <IconButton icon="under" label="קו מתחת לטקסט" size={20} onClick={() => markSelected('underline')} />
    <IconButton icon="strike" label="קו חוצה על הטקסט" size={20} onClick={() => markSelected('strikethrough')} />
    <IconButton icon="link" label="קישור על הטקסט" size={20} onClick={linkSelected} />
    <IconButton icon="search" label="חיפוש במסמך" size={20} onClick={searchSelected} />
    {close && <IconButton icon="x" label="ביטול הסימון" size={20} onClick={unselect} />}
  </>
)
