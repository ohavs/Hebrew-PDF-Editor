import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as m from 'motion/react-m'
import { useUIStore } from '../store'
import { onSystemBack } from '../native/back'
import { useIsMobile } from '../hooks/useIsMobile'
import { startPointerDrag } from '../utils/pointerDrag'
import { IconButton, Seg } from '../ui/controls'
import { Icon } from '../ui/Icon'
import { isConvex, type Quad } from './fit'
import { removeShot, setCorners, setLook, turnShot, usePages, type Shot } from './pages'
import type { Look } from './clean'

export const LOOKS: Array<{ value: Look; label: string }> = [{ value: 'color', label: 'צבע' }, { value: 'gray', label: 'אפור' }, { value: 'ink', label: 'שחור־לבן' }, { value: 'photo', label: 'צילום' }]

export function takeAway(id: number) {
  const back = removeShot(id)
  if (back) useUIStore.getState().addToast('הדף נמחק', 'info', back)
}

/** One scanned page, large: how it looks, and where its corners are on the photograph. */
export const PageView: React.FC<{ id: number; onGo: (id: number | null) => void }> = ({ id, onGo }) => {
  const shots = usePages(s => s.shots), at = shots.findIndex(s => s.id === id), shot = shots[at]
  const [corners, setMode] = useState(false)
  const close = () => corners ? setMode(false) : onGo(null)
  const now = useRef(close)
  now.current = close
  useEffect(() => onSystemBack(() => now.current()), [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); now.current() }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])
  useEffect(() => { if (!shot) onGo(null) }, [shot, onGo])
  if (!shot) return null

  const remove = () => { onGo((shots[at + 1] ?? shots[at - 1])?.id ?? null); takeAway(id) }
  return createPortal(
    <m.div className="cam one no-print" role="dialog" aria-modal="true" aria-label={`דף ${at + 1}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .16 }}>
      {corners ? <Corners shot={shot} onClose={() => setMode(false)} /> : <>
        <header>
          <IconButton icon="back" label="חזרה לכל הדפים" onClick={() => onGo(null)} />
          <b className="grow">דף {at + 1} מתוך {shots.length}</b>
          {shots.length > 1 && <>
            <IconButton icon="back" label="הדף הקודם" disabled={at === 0} onClick={() => onGo(shots[at - 1].id)} />
            <IconButton icon="next" label="הדף הבא" disabled={at === shots.length - 1} onClick={() => onGo(shots[at + 1].id)} />
          </>}
        </header>
        <div className="cam-room">{shot.view ? <img key={shot.view} className="cam-page" src={shot.view} alt={`דף ${at + 1}`} aria-busy={!shot.ready || undefined} /> : <span role="status">{shot.failed ? 'לא ניתן לעבד את הדף' : 'מכין את הדף…'}</span>}</div>
        <footer>
          <Seg value={shot.look} options={LOOKS} onChange={look => setLook(look, id)} />
          <div className="acts">
            <button type="button" onClick={() => setMode(true)}><Icon name="corners" />פינות</button>
            <button type="button" onClick={() => turnShot(id)}><Icon name="rotate" />סיבוב</button>
            <button type="button" onClick={remove}><Icon name="trash" />מחיקה</button>
          </div>
        </footer>
      </>}
    </m.div>, document.body)
}

const NAMES = ['הפינה הראשונה', 'הפינה השנייה', 'הפינה השלישית', 'הפינה הרביעית']
const ALL: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
/** How many times larger the part under the finger is drawn */
const GLASS = 2.6

const Corners: React.FC<{ shot: Shot; onClose: () => void }> = ({ shot, onClose }) => {
  const [quad, setQuad] = useState<Quad>(shot.quad), [held, setHeld] = useState<number | null>(null)
  const phone = useIsMobile(), box = useRef<HTMLDivElement>(null)
  const [w, h] = shot.size, bent = !isConvex(quad)
  /** How far out of the photograph a corner of the page is. There is room around it for that much. */
  const [out] = useState(() => Math.max(0, ...shot.quad.flatMap(p => [-p.x, p.x - 1, -p.y, p.y - 1]))), fit = (v: number) => Math.min(1 + out, Math.max(-out, v))

  /** A corner by itself, or a side with both of its corners */
  const drag = (which: number[]) => (e: React.PointerEvent) => {
    e.preventDefault()
    const from = quad, r = box.current!.getBoundingClientRect()
    setHeld(which.length === 1 ? which[0] : null)
    startPointerDrag(e, {
      onMove: (dx, dy) => setQuad(from.map((p, i) => which.includes(i) ? { x: fit(p.x + dx / r.width), y: fit(p.y + dy / r.height) } : p) as Quad),
      onEnd: () => setHeld(null),
    })
  }
  const nudge = (i: number) => (e: React.KeyboardEvent) => {
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]
    if (!by) return
    e.preventDefault()
    const k = (e.shiftKey ? 10 : 1) / Math.max(w, h)
    setQuad(q => q.map((p, j) => j === i ? { x: fit(p.x + by[0] * k), y: fit(p.y + by[1] * k) } : p) as Quad)
  }
  const points = quad.map(p => `${p.x * 1000},${p.y * 1000}`).join(' ')
  const at = held === null ? null : quad[held]
  return <>
    <header>
      <IconButton icon="x" label="ביטול" onClick={onClose} />
      <b className="grow">פינות הדף</b>
      <button type="button" className="pill" onClick={() => setQuad(ALL)}>כל התמונה</button>
    </header>
    <div className="cam-room">
      <div ref={box} className="cam-view" style={{ '--wide': w, '--high': h, '--room': 1 / (1 + 2 * out) } as React.CSSProperties}>
        <img src={shot.url} alt="" draggable={false} />
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          <path className="out" fillRule="evenodd" d={`M0 0H1000V1000H0Z M${points.replaceAll(' ', 'L')}Z`} /><polygon points={points} className={bent ? 'bent' : ''} />
        </svg>
        {quad.map((p, i) => { const n = quad[(i + 1) % 4]; return <span key={`s${i}`} className="side-hold" onPointerDown={drag([i, (i + 1) % 4])} style={{ left: `${(p.x + n.x) * 50}%`, top: `${(p.y + n.y) * 50}%`, rotate: `${Math.atan2((n.y - p.y) * h, (n.x - p.x) * w)}rad` }} /> })}
        {quad.map((p, i) => <button key={i} type="button" className="corner-hold" aria-label={NAMES[i]} onPointerDown={drag([i])} onKeyDown={nudge(i)} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} />)}
        {at && <Glass url={shot.url} at={at} quad={quad} box={box.current!} phone={phone} />}
      </div>
    </div>
    <footer>
      <p role="status">{bent ? 'הפינות מצטלבות' : phone ? 'גוררים פינה או צד אל קצה הדף' : 'גוררים פינה או צד אל קצה הדף. החיצים מזיזים פינה בעדינות'}</p>
      <button type="button" className="pill" disabled={bent} style={{ minHeight: 52, width: '100%' }} onClick={() => { setCorners(shot.id, quad); onClose() }}><Icon name="check" />זהו</button>
    </footer>
  </>
}

/** What is under the finger, larger, in the corner of the picture that is far from it. */
const Glass: React.FC<{ url: string; at: { x: number; y: number }; quad: Quad; box: HTMLElement; phone: boolean }> = ({ url, at, quad, box, phone }) => {
  const { width, height } = box.getBoundingClientRect(), R = phone ? 62 : 80
  return (
    <div className="glass" aria-hidden="true" style={{ width: R * 2, height: R * 2, top: at.y < .5 && at.x < .5 ? undefined : 8, bottom: at.y < .5 && at.x < .5 ? 8 : undefined, left: 8 }}>
      <img src={url} alt="" style={{ width: width * GLASS, height: height * GLASS, left: R - at.x * width * GLASS, top: R - at.y * height * GLASS }} />
      <svg viewBox={`${at.x * width - R / GLASS} ${at.y * height - R / GLASS} ${2 * R / GLASS} ${2 * R / GLASS}`}><polygon points={quad.map(p => `${p.x * width},${p.y * height}`).join(' ')} /></svg>
    </div>
  )
}
