import React, { useEffect, useRef, useState } from 'react'
import { usePDFStore, useAnnotationsStore, useUIStore, usePick } from '../../../store'
import { changed } from '../../../forms/read'
import { useEditedBytes, usePageOps } from '../../../hooks/usePageOps'
import { PAPERS, WHOLE, cropPages, emptySides, least, paperFor, resizePages, uncropPages, type Cut, type Paper } from '../../../utils/pageSize'
import { IconButton, Options, Seg } from '../../../ui/controls'
import { EmptyHint, GhostButton, InfoBar, PrimaryButton, ToolSide, loadEditedForRender, parseRanges, renderPageCanvas } from '../toolsShared'

type Which = 'all' | 'this' | 'some'
const LEAST = 0.08
const cm = (points: number) => (points / 72 * 2.54).toFixed(1).replace('.0', '')
const nameOf = ([w, h]: readonly [number, number]) =>
  (Object.keys(PAPERS) as Paper[]).find(p => { const [a, b] = paperFor(PAPERS[p], w, h); return Math.abs(a - w) < 3 && Math.abs(b - h) < 3 })

export const CropPanel: React.FC = () => {
  const { pdfDoc, pageOrder, pageInfos, currentPage, pageCount } = usePick(usePDFStore, 'pdfDoc', 'pageOrder', 'pageInfos', 'currentPage', 'pageCount')
  const { annotations, formFields } = usePick(useAnnotationsStore, 'annotations', 'formFields')
  const { addToast } = usePick(useUIStore, 'addToast')
  const { changePages } = usePageOps()
  const getEdited = useEditedBytes()
  const [mode, setMode] = useState<'crop' | 'size'>('crop')
  const [which, setWhich] = useState<Which>('all'), [range, setRange] = useState('')
  const [at, setAt] = useState(() => Math.max(0, pageOrder.indexOf(currentPage)))
  const [cut, setCut] = useState<Cut>(WHOLE)
  const [paper, setPaper] = useState<Paper | 'same'>('A4')
  const [busy, setBusy] = useState('')
  const [picture, setPicture] = useState<{ url: string; size: [number, number] } | null>(null)

  // The pages as they will be saved, with what was written on them. As it is, when nothing was
  const source = useRef<{ of: unknown[]; doc: Promise<any> } | null>(null)
  const now = [pdfDoc, annotations, formFields, pageOrder, pageInfos.map(i => i.rotation || 0).join()]
  const pages = () => {
    if (!source.current || source.current.of.some((x, i) => x !== now[i])) {
      const plain = !annotations.length && !formFields.some(changed) && pageOrder.every((n, i) => n === i) && !pageInfos.some(i => (i.rotation || 0) % 360)
      source.current = { of: now, doc: plain ? Promise.resolve(pdfDoc) : loadEditedForRender(getEdited) }
    }
    return source.current.doc
  }

  useEffect(() => {
    if (!pdfDoc) return
    let live = true
    ;(async () => {
      const doc = await pages(), n = Math.min(at, doc.numPages - 1) + 1
      const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 })
      const canvas = await renderPageCanvas(doc, n, Math.min(1.6, 900 / Math.max(width, height)))
      if (live) setPicture({ url: canvas.toDataURL('image/jpeg', 0.85), size: [width, height] })
    })().catch(console.error)
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, ...now])

  if (!pdfDoc) return <EmptyHint />

  const chosen = which === 'all' ? pageOrder.map((_, i) => i) : which === 'this' ? [at] : parseRanges(range, pageCount).map(n => n - 1)
  const target: readonly [number, number] | null = paper === 'same' ? picture?.size ?? null : PAPERS[paper]
  const run = async (what: () => Promise<void>, doing: string) => {
    if (!chosen.length) { addToast(`אין דפים כאלה. במסמך ${pageCount} דפים`, 'warning'); return }
    setBusy(doing)
    try { await what() } catch (e) { console.error(e); addToast('הדפים לא השתנו', 'error') } finally { setBusy('') }
  }
  const crop = () => run(async () => {
    if (await changePages(doc => cropPages(doc, chosen, cut))) { setCut(WHOLE); addToast(chosen.length === 1 ? 'הדף נחתך' : `${chosen.length} דפים נחתכו`, 'success') }
  }, 'חותך…')
  const uncrop = () => run(async () => {
    if (await changePages(doc => uncropPages(doc, chosen))) { setCut(WHOLE); addToast('מה שהוסתר חזר', 'success') } else addToast('אין בדפים האלה חלק מוסתר', 'info')
  }, 'מחזיר…')
  const resize = () => run(async () => {
    if (target && await changePages(doc => resizePages(doc, chosen, target))) addToast(chosen.length === 1 ? 'גודל הדף השתנה' : `הגודל של ${chosen.length} דפים השתנה`, 'success')
  }, 'משנה גודל…')
  const findSides = () => run(async () => {
    const doc = await pages()
    let sides: Cut | null = null
    for (const [i, n] of chosen.entries()) {
      if (i % 10 === 0) setBusy(`בודק דף ${i + 1} מתוך ${chosen.length}…`)
      const { width } = (await doc.getPage(n + 1)).getViewport({ scale: 1 }), canvas = await renderPageCanvas(doc, n + 1, 220 / width), empty = emptySides(canvas)
      canvas.width = 0
      if (empty) sides = sides ? least(sides, empty) : empty
    }
    if (!sides || Math.max(...Object.values(sides)) < 0.01) addToast('אין כאן שוליים ריקים', 'info')
    else setCut(sides)
  }, 'בודק…')

  const uncut = !Object.values(cut).some(v => v > 0.001)
  const size = picture && `${cm(picture.size[0])} × ${cm(picture.size[1])} ס"מ`
  return (
    <div className="panel">
      <Seg<'crop' | 'size'> value={mode} options={[{ value: 'crop', label: 'חיתוך' }, { value: 'size', label: 'גודל הדף' }]} onChange={setMode} />
      {picture && <Preview picture={picture} cut={mode === 'crop' ? cut : null} onCut={setCut} paper={mode === 'size' && target ? paperFor(target, ...picture.size) : null} />}
      <div className="row" style={{ justifyContent: 'center' }}>
        <IconButton icon="back" label="הדף הקודם" disabled={at <= 0} onClick={() => setAt(at - 1)} />
        <span className="m" style={{ minWidth: 150, textAlign: 'center' }}>דף {at + 1} מתוך {pageCount}{size && <><br />{size}{picture && nameOf(picture.size) && ` · ${nameOf(picture.size)}`}</>}</span>
        <IconButton icon="next" label="הדף הבא" disabled={at >= pageCount - 1} onClick={() => setAt(at + 1)} />
      </div>
      <ToolSide>
        {mode === 'crop' ? <InfoBar text="גוררים את הקצוות על הדף. מה שנחתך מוסתר ולא נמחק מהקובץ." /> : (
          <Options<Paper | 'same'> label="גודל חדש" value={paper} onChange={setPaper} options={[
            { value: 'A4', label: 'A4', desc: '21 × 29.7 ס"מ' }, { value: 'A5', label: 'A5', desc: '14.8 × 21 ס"מ' }, { value: 'A3', label: 'A3', desc: '29.7 × 42 ס"מ' },
            { value: 'Letter', label: 'Letter', desc: '21.6 × 27.9 ס"מ' }, { value: 'same', label: 'כמו הדף שמוצג', desc: 'כל הדפים בגודל אחד' },
          ]} />
        )}
        <Seg<Which> label="באילו דפים?" value={which} options={[{ value: 'all', label: 'בכולם' }, { value: 'this', label: `בדף ${at + 1}` }, { value: 'some', label: 'בחלק' }]} onChange={setWhich} />
        {which === 'some' && <input className="t" value={range} onChange={e => setRange(e.target.value)} aria-label="מספרי הדפים" placeholder="לדוגמה: 1-3, 5" dir="ltr" style={{ textAlign: 'center' }} />}
        {mode === 'crop' ? <>
          <GhostButton onClick={findSides} disabled={!!busy}>חיתוך השוליים הריקים</GhostButton>
          <PrimaryButton onClick={crop} busy={!!busy} disabled={!!busy || uncut}>{busy || (chosen.length === 1 ? 'חיתוך הדף' : 'חיתוך הדפים')}</PrimaryButton>
          <GhostButton onClick={uncrop} disabled={!!busy}>החזרת מה שנחתך</GhostButton>
        </> : <PrimaryButton onClick={resize} busy={!!busy} disabled={!!busy || !target}>{busy || 'שינוי הגודל'}</PrimaryButton>}
      </ToolSide>
    </div>
  )
}

const HANDLES = [['top'], ['right'], ['bottom'], ['left'], ['top', 'right'], ['bottom', 'right'], ['bottom', 'left'], ['top', 'left']] as Array<Array<keyof Cut>>
const SIDES: Record<keyof Cut, string> = { top: 'למעלה', right: 'מימין', bottom: 'למטה', left: 'משמאל' }
const OPPOSITE: Record<keyof Cut, keyof Cut> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
const inside = (v: number, max: number) => Math.min(Math.max(0, v), max)

const pc = (v: number) => `${v * 100}%`
/** What stays, as the corners of a shape. */
const corners = (c: Cut) => [[c.left, c.top], [1 - c.right, c.top], [1 - c.right, 1 - c.bottom], [c.left, 1 - c.bottom], [c.left, c.top]].map(p => p.map(pc).join(' ')).join(', ')
/** Where a handle sits on the frame, and the way it goes. */
function place(sides: Array<keyof Cut>): React.CSSProperties {
  const on = (first: keyof Cut, last: keyof Cut) => sides.includes(first) ? '0%' : sides.includes(last) ? '100%' : '50%'
  const down = sides.includes('top') || sides.includes('bottom'), across = sides.includes('left') || sides.includes('right')
  const falling = sides.includes('top') === sides.includes('left')
  return { top: on('top', 'bottom'), left: on('left', 'right'), cursor: down && across ? falling ? 'nwse-resize' : 'nesw-resize' : down ? 'ns-resize' : 'ew-resize' }
}

/** The page with what will be cut away darkened, or on its new paper. */
const Preview: React.FC<{ picture: { url: string; size: [number, number] }; cut: Cut | null; onCut: (c: Cut) => void; paper: [number, number] | null }> = ({ picture, cut, onCut, paper }) => {
  const box = useRef<HTMLDivElement>(null)
  const [w, h] = paper ?? picture.size
  /** What is held: some sides, or the whole frame when none. */
  const drag = (sides: Array<keyof Cut>) => (e: React.PointerEvent) => {
    if (e.button || !cut) return
    e.preventDefault(); e.stopPropagation()
    const el = e.currentTarget as HTMLElement, { width, height } = box.current!.getBoundingClientRect(), from = cut, x0 = e.clientX, y0 = e.clientY
    el.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => {
      const x = (m.clientX - x0) / width, y = (m.clientY - y0) / height, by: Cut = { left: x, right: -x, top: y, bottom: -y }
      if (sides.length) { onCut({ ...from, ...Object.fromEntries(sides.map(s => [s, inside(from[s] + by[s], 1 - LEAST - from[OPPOSITE[s]])])) }); return }
      const dx = Math.min(Math.max(x, -from.left), from.right), dy = Math.min(Math.max(y, -from.top), from.bottom)
      onCut({ left: from.left + dx, right: from.right - dx, top: from.top + dy, bottom: from.bottom - dy })
    }
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end) }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  }
  const key = (side: keyof Cut) => (e: React.KeyboardEvent) => {
    const inward = { top: 'ArrowDown', bottom: 'ArrowUp', left: 'ArrowRight', right: 'ArrowLeft' }[side], outward = { top: 'ArrowUp', bottom: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[side]
    if (e.key !== inward && e.key !== outward) return
    e.preventDefault()
    onCut({ ...cut!, [side]: inside(cut![side] + (e.key === inward ? 0.01 : -0.01), 1 - LEAST - cut![OPPOSITE[side]]) })
  }
  return (
    <div className="cropper" style={{ aspectRatio: `${w} / ${h}`, maxWidth: `calc(min(52vh, 560px) * ${w / h})` }} ref={box} dir="ltr">
      <img src={picture.url} alt="הדף" draggable={false} />
      {cut && <div className="gone" style={{ clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${corners(cut)})` }} />}
      {cut && (
        <div className="cut-to" style={{ top: pc(cut.top), right: pc(cut.right), bottom: pc(cut.bottom), left: pc(cut.left) }} onPointerDown={drag([])}>
          {HANDLES.map(sides => {
            const one = sides.length === 1 ? sides[0] : null
            return <span key={sides.join()} data-hold={sides.join('-')} style={place(sides)} onPointerDown={drag(sides)} {...(one ? {
              role: 'slider', tabIndex: 0, 'aria-label': `חיתוך ${SIDES[one]}`, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(cut[one] * 100), onKeyDown: key(one),
            } : { 'aria-hidden': true })} />
          })}
        </div>
      )}
    </div>
  )
}
