import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import type { Annotation, HighlightAnnotation, Rect, TextBoxAnnotation } from '../store/types'
import { useIsMobile } from '../hooks/useIsMobile'
import { bounds, ends, frame, isLine, PIN, turnOf, union } from './geometry'
import { newSignature, newStamp, scroller } from './gestures'
import { NoteCard } from './NoteCard'
import { MarkView, ObjectView } from './ObjectView'
import { lineAtPoint } from '../utils/textEdit'
import { known, readText } from './pageText'
import { QuickBar } from './QuickBar'
import { useEdit } from './state'

interface Props { pageIndex: number; width: number; height: number; zoom: number }

const MARKING = ['highlight', 'underline', 'strikethrough']
const isMark = (a: Annotation): a is HighlightAnnotation => MARKING.includes(a.type)

/** All that lies on one page: what covers its print, the marks on it, the objects, and the frame of what is selected. */
export const Stage = memo<Props>(({ pageIndex, width, height, zoom }) => {
  const objects = useAnnotationsStore(useShallow(s => s.annotations.filter(a => a.pageIndex === pageIndex)))
  const draft = useEdit(s => s.draft?.pageIndex === pageIndex ? s.draft : null)
  const pdfDoc = usePDFStore(s => s.pdfDoc)
  const reading = useUIStore(s => s.activeTool === 'edit-text' || MARKING.includes(s.activeTool))
  // The words are needed the moment the pointer goes down
  useEffect(() => { if (reading && pdfDoc) readText(pdfDoc, pageIndex) }, [reading, pdfDoc, pageIndex])

  const lay = { width, height, transform: `scale(${zoom})` }
  const marks = objects.filter(isMark)
  if (draft && isMark(draft)) marks.push(draft)
  const covers = objects.filter((a): a is TextBoxAnnotation => a.type === 'textbox' && !!a.cover)
  return (
    <>
      {covers.length > 0 && (
        <div className="layer" style={{ ...lay, zIndex: 4 }}>
          {covers.map(a => { const { rect: r, color } = a.cover!; return <i key={a.id} className="obj" data-cover style={{ left: r.x, top: r.y, width: r.width, height: r.height, background: color }} /> })}
        </div>
      )}
      {marks.length > 0 && <div className="layer" data-marks style={{ ...lay, zIndex: 5, mixBlendMode: 'multiply' }}>{marks.map(a => <MarkView key={a.id} a={a} />)}</div>}
      <div className="layer" data-objects style={{ ...lay, zIndex: 10 }}>
        {objects.map(a => isMark(a) ? null : <ObjectView key={a.id} a={a} zoom={zoom} />)}
        {draft && !isMark(draft) && <ObjectView a={draft} zoom={zoom} />}
        <Ghost pageIndex={pageIndex} zoom={zoom} />
      </div>
      <Above objects={objects} pageIndex={pageIndex} width={width} height={height} zoom={zoom} />
    </>
  )
})

/** What is about to be put down, under the mouse. */
const Ghost: React.FC<{ pageIndex: number; zoom: number }> = ({ pageIndex, zoom }) => {
  const tool = useUIStore(s => s.activeTool)
  useUIStore(s => s.styles.stamp)
  const at = useEdit(s => s.over?.page === pageIndex ? s.over.at : null)
  if (!at) return null
  const a = tool === 'stamp' ? newStamp(pageIndex, at) : tool === 'signature' ? newSignature(pageIndex, at) : null
  return a && <div style={{ opacity: 0.55 }}><ObjectView a={a} zoom={zoom} /></div>
}

/** The frame and the rest of what helps the hand. At the size of the screen, whatever the zoom. */
const Above: React.FC<Props & { objects: Annotation[] }> = ({ objects, pageIndex, width, height, zoom }) => {
  const ids = useAnnotationsStore(s => s.selectedIds)
  const typing = useEdit(s => s.typing)
  const busy = useEdit(s => s.busy)
  const marquee = useEdit(s => s.marquee?.page === pageIndex ? s.marquee.rect : null)
  const guides = useEdit(s => s.guides?.page === pageIndex ? s.guides.lines : null)
  const note = useEdit(s => s.note)
  const eraser = useUIStore(s => s.activeTool === 'eraser' ? s.styles.eraser.size : 0)
  const rubber = useEdit(s => eraser && s.over?.page === pageIndex ? s.over.at : null)
  const tool = useUIStore(s => s.activeTool)
  const phone = useIsMobile()
  const mine = objects.filter(a => ids.includes(a.id) && !(a.type === 'textbox' && a.gone))
  const open = objects.find(a => a.id === note)
  const working = tool === 'select' || tool === 'text' || tool === 'edit-text'
  return (
    <div className="above" style={{ width: width * zoom, height: height * zoom }}>
      {working && mine.map(a => <Frame key={a.id} a={a} zoom={zoom} single={ids.length === 1} typing={typing === a.id} phone={phone} />)}
      {tool === 'edit-text' && <Editable pageIndex={pageIndex} zoom={zoom} />}
      {marquee && <div className="marquee" style={px(marquee, zoom)} />}
      {guides?.map((g, i) => <i key={i} className="guide" data-align-guide={g.axis} style={g.axis === 'x' ? { left: g.at * zoom, top: 0, width: 1, height: '100%' } : { top: g.at * zoom, left: 0, height: 1, width: '100%' }} />)}
      {rubber && <i className="rubber" style={{ left: rubber.x * zoom, top: rubber.y * zoom, width: eraser, height: eraser }} />}
      {working && !phone && !busy && !typing && !open && mine.length > 0 && mine[mine.length - 1].id === ids[ids.length - 1] && (
        <Beside box={union(mine.map(bounds))} zoom={zoom} width={width * zoom} below={mine.length === 1 && canTurn(mine[0]) ? 40 : 12}><QuickBar /></Beside>
      )}
      {open?.type === 'sticky' && <NoteCard a={open} at={{ x: open.position.x * zoom, y: open.position.y * zoom, pin: Math.max(PIN * zoom, 26) }} width={width * zoom} />}
    </div>
  )
}

/** Which of the page's own lines can be edited: all of them faintly, and the one under the mouse. */
const Editable: React.FC<{ pageIndex: number; zoom: number }> = ({ pageIndex, zoom }) => {
  const pdfDoc = usePDFStore(s => s.pdfDoc)
  const at = useEdit(s => s.over?.page === pageIndex ? s.over.at : null)
  const taken = useAnnotationsStore(useShallow(s => s.annotations.flatMap(a => a.type === 'textbox' && a.cover && a.pageIndex === pageIndex ? [a.cover.rect.y + a.cover.rect.height / 2] : [])))
  const [, read] = useState(0)
  useEffect(() => { let live = true; readText(pdfDoc, pageIndex).then(() => { if (live) read(n => n + 1) }); return () => { live = false } }, [pdfDoc, pageIndex])
  const text = known(pdfDoc, pageIndex), lines = text?.lines ?? []
  // The very line that a press here would open
  const hit = at && text ? lineAtPoint(text.raw, at) : null, aim = hit?.kind === 'line' ? hit.line.rect : null
  const over = aim && lines.find(l => l.rect.x === aim.x && l.rect.y === aim.y)
  return (
    <div data-text-edit-layer style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {lines.map((l, i) => taken.some(y => y > l.rect.y && y < l.rect.y + l.rect.height) ? null
        : <i key={i} className={`editable ${l === over ? 'on' : ''}`} data-text-edit-hover={l === over || undefined} style={px(l.rect, zoom)} />)}
    </div>
  )
}

const px = (r: Rect, zoom: number) => ({ left: r.x * zoom, top: r.y * zoom, width: r.width * zoom, height: r.height * zoom })
const canTurn = (a: Annotation) => ['textbox', 'image', 'signature', 'stamp'].includes(a.type)

const SPOTS = { n: [50, 0], s: [50, 100], e: [100, 50], w: [0, 50], ne: [100, 0], nw: [0, 0], se: [100, 100], sw: [0, 100] } as const
const LOOKS = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 } as const
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize']

const Frame: React.FC<{ a: Annotation; zoom: number; single: boolean; typing: boolean; phone: boolean }> = ({ a, zoom, single, typing, phone }) => {
  const onText = 'quads' in a && a.quads
  if (onText) return <>{onText.map((q, i) => <div key={i} className="frame thin" data-body={a.id} style={px(q, zoom)} />)}</>
  if (a.type === 'sticky') {
    const size = Math.max(PIN, 26.4 / zoom)
    const mid = { x: a.position.x + PIN / 2, y: a.position.y + PIN / 2 }
    return <div className="frame round" data-frame style={px({ x: mid.x - size / 2 - 2, y: mid.y - size / 2 - 2, width: size + 4, height: size + 4 }, zoom)}><div data-body={a.id} className="grip" /></div>
  }
  const deg = turnOf(a), box = px(frame(a), zoom)
  if (isLine(a)) {
    const [p, q] = ends(a as any)
    return (
      <div className={`frame ${single ? 'bare' : ''}`} data-frame style={box}>
        {single && [['a', p], ['b', q]].map(([h, at]: any) => <i key={h} className="handle round" data-handle={h} style={{ left: at.x * zoom - box.left, top: at.y * zoom - box.top, cursor: 'move' }} />)}
      </div>
    )
  }
  const own = a.type === 'image' || a.type === 'signature' || a.type === 'stamp'
  // On something small they stand a little away, and leave it to be taken hold of
  const room = phone ? 120 : 48, away = phone ? 15 : 5
  const outX = box.width < room ? away : 0, outY = box.height < room && !(a.type === 'textbox' && box.height < 40) ? away : 0
  const flat = box.height < 40, slim = box.width < 40
  const shown = (Object.keys(SPOTS) as Array<keyof typeof SPOTS>).filter(h => {
    if (h.length === 2) return !(a.type === 'textbox' && (flat || slim))
    if (own) return false
    return h === 'n' || h === 's' ? !slim && !(a.type === 'textbox' && flat) : !flat || a.type === 'textbox'
  })
  return (
    <div className={`frame ${typing ? 'typing-in' : ''}`} data-frame style={{ ...box, transform: deg ? `rotate(${deg}deg)` : undefined }}>
      {typing ? ['n', 's', 'e', 'w'].map(s => <i key={s} data-rim className={`rim ${s}`} />) : <div data-body={a.id} className="grip" />}
      {single && shown.map(h => (
        <i key={h} className={`handle ${h.length === 1 ? 'edge ' + (h === 'n' || h === 's' ? 'flat' : 'tall') : ''}`} data-handle={h}
          style={{ left: `calc(${SPOTS[h][0]}% + ${(SPOTS[h][0] / 50 - 1) * outX}px)`, top: `calc(${SPOTS[h][1]}% + ${(SPOTS[h][1] / 50 - 1) * outY}px)`, cursor: CURSORS[Math.round((LOOKS[h] + deg + 360) / 45) % 4] }} />
      ))}
      {single && canTurn(a) && !typing && <i className="handle round turn" data-handle="rotate" title="סיבוב" />}
    </div>
  )
}

/** Next to the selection, on the side where there is room. */
const Beside: React.FC<{ box: Rect; zoom: number; width: number; below: number; children: React.ReactNode }> = ({ box, zoom, width, below, children }) => {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const { x, y, width: w, height: h } = box
  useLayoutEffect(() => {
    const el = ref.current!, view = scroller().getBoundingClientRect(), page = el.offsetParent!.getBoundingClientRect()
    const top = y * zoom - el.offsetHeight - 14, fits = page.top + top > view.top + 4
    const left = x * zoom + w * zoom / 2 - el.offsetWidth / 2
    const min = Math.max(4, view.left - page.left + 4), max = Math.min(width, view.right - page.left) - el.offsetWidth - 4
    setAt({ left: Math.max(min, Math.min(max, left)), top: fits ? top : (y + h) * zoom + below })
  }, [x, y, w, h, zoom, width, below])
  return <div ref={ref} data-ui className="beside" style={at ?? { visibility: 'hidden' }}>{children}</div>
}
