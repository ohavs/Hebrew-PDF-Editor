import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { reflow, useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import type { Annotation, DrawAnnotation, ShapeAnnotation, StampAnnotation, TextBoxAnnotation } from '../store/types'
import { Icon } from '../ui/Icon'
import { around, arrowPath, boxPath, ellipsePath, ends, PIN, strokePath, strips, svg } from './geometry'
import { keepInView, stopTyping } from './gestures'
import { useEdit } from './state'
import { STAMP_OPACITY, stampLines } from './stamp'
import { alignOf, fontsVersion, isRtl, layout, needFont, onFonts, piecesOf, settled, styleOf, type Line } from './text'

type Of<T extends Annotation['type']> = Extract<Annotation, { type: T }>
const at = (r: { x: number; y: number; width: number; height: number }, deg = 0): React.CSSProperties =>
  ({ left: r.x, top: r.y, width: r.width, height: r.height, transform: deg ? `rotate(${deg}deg)` : undefined })

/** One object as it lies on the page. Drawn again only when it changes itself. */
export const ObjectView = memo<{ a: Annotation; zoom: number }>(({ a, zoom }) => {
  switch (a.type) {
    case 'textbox': return a.gone ? null : <TextView a={a} />
    case 'image':
      if (a.fixed) return <img className="obj" data-fixed src={a.imageData} alt="" draggable={false} style={at(a.rect, a.rotation)} />
      return <img data-object={a.id} data-kind="image" className="obj hit" src={a.imageData} alt="" draggable={false}
        style={{ ...at(a.rect, a.rotation), opacity: a.opacity, borderRadius: a.cornerRadius }} />
    case 'signature':
      return <img data-object={a.id} data-kind="signature" className="obj hit" src={a.imageData} alt="חתימה" draggable={false}
        style={{ ...at(a.rect, a.rotation), opacity: a.opacity ?? 1 }} />
    case 'stamp': return <StampView a={a} />
    case 'draw': return <InkView a={a} zoom={zoom} />
    case 'shape': return a.fixed ? <i className="obj" data-fixed style={{ ...at(a.rect), background: a.fillColor }} /> : <ShapeView a={a} zoom={zoom} />
    case 'sticky': return <Pin a={a} zoom={zoom} />
    default: return null
  }
})

/** Highlights and lines along text. They lie under all the rest, and the print shows through. */
export const MarkView = memo<{ a: Of<'highlight' | 'underline' | 'strikethrough'> }>(({ a }) => (
  <div data-object={a.id} data-kind={a.type} style={{ opacity: a.opacity }}>
    {strips(a).map((r, i) => <i key={i} className="obj" style={{ ...at(r), background: a.color, borderRadius: a.type === 'highlight' ? 1.5 : 0 }} />)}
    {(a.quads ?? [a.rect]).map((r, i) => <i key={`h${i}`} className="obj hit" style={at(r)} />)}
  </div>
))

const lettering = (a: TextBoxAnnotation): React.CSSProperties => {
  const s = styleOf(a), align = alignOf(a)
  return {
    padding: `${s.padY}px ${s.padX}px`, color: a.color,
    fontFamily: `'${a.fontFamily}', 'Heebo', sans-serif`, fontSize: a.fontSize, fontWeight: a.fontWeight === 'bold' ? 700 : 400, fontStyle: a.fontStyle,
    lineHeight: `${s.lineHeight}px`, letterSpacing: s.letterSpacing || undefined, textAlign: align === 'justify' ? (isRtl(a) ? 'right' : 'left') : align,
    textDecorationLine: a.textDecoration, textDecorationThickness: '.055em', textUnderlineOffset: '.12em',
    background: s.background ?? undefined, borderRadius: s.radius,
    // Lies half inside the edge and half outside, without moving the words
    ...(s.borderWidth ? { '--edge': `${s.borderWidth}px solid ${s.borderColor}`, '--edge-in': `${-s.borderWidth / 2}px` } : {}),
  } as React.CSSProperties
}

/** The words of a line, each stretch in its own look. */
const written = (a: TextBoxAnnotation, line: Line) => {
  const text = line.text.trimEnd()
  return !a.spans ? text : piecesOf(a, text, line.at).map(({ text, style: s, shade }, i) =>
    <span key={i} style={{ fontWeight: s.fontWeight === 'bold' ? 700 : 400, fontStyle: s.fontStyle, color: s.color, textDecorationLine: s.textDecoration, textDecorationThickness: '.055em', textUnderlineOffset: '.12em', background: shade }}>{text}</span>)
}

const TextView: React.FC<{ a: TextBoxAnnotation }> = ({ a }) => {
  const typing = useEdit(s => s.typing === a.id)
  const fonts = useSyncExternalStore(onFonts, fontsVersion)
  const { lines } = useMemo(() => layout(a), [a, fonts]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { needFont(a) }, [a.fontFamily, a.fontWeight, a.fontStyle]) // eslint-disable-line react-hooks/exhaustive-deps
  // Its size was taken before its font had arrived
  useEffect(() => {
    if (!fonts) return
    const now = settled(a, usePDFStore.getState().pageInfos[a.pageIndex] ?? { width: 595 })
    const more = now.rect.height - a.rect.height
    if (Math.abs(now.rect.width - a.rect.width) > 0.5 || (a.flow ? Math.abs(more) : more) > 0.5) {
      useAnnotationsStore.setState(s => ({ annotations: s.annotations.map(x => x === a ? now : x) }))
      if (a.flow) reflow([a.pageIndex])
    }
  }, [fonts]) // eslint-disable-line react-hooks/exhaustive-deps
  if (typing) return <Typing a={a} />
  const spread = alignOf(a) === 'justify'
  return (
    <div data-object={a.id} data-kind="textbox" dir={isRtl(a) ? 'rtl' : 'ltr'} className="obj hit words" style={{ ...at(a.rect, a.rotation), ...lettering(a), ...a.spans ? { textDecorationLine: 'none' } : {}, opacity: a.opacity ?? 1 }}>
      {lines.map((l, i) => <div key={i} style={spread && l.more ? { textAlign: 'justify', textAlignLast: 'justify', whiteSpace: 'normal' } : undefined}>{written(a, l) || '​'}</div>)}
    </div>
  )
}

/** The same box while it is typed in. */
const Typing: React.FC<{ a: TextBoxAnnotation }> = ({ a }) => {
  const ref = useRef<HTMLTextAreaElement>(null)
  const pushed = useRef(useEdit.getState().fresh === a.id)
  useLayoutEffect(() => {
    const el = ref.current!, { caret } = useEdit.getState()
    el.focus({ preventScroll: true })
    const to = caret ?? el.value.length
    el.setSelectionRange(to, to)
    const left = keepInView(el)
    return () => {
      left()
      // Undone from under the caret
      if (useEdit.getState().typing === a.id && !useAnnotationsStore.getState().annotations.some(x => x.id === a.id)) useEdit.setState({ typing: null, fresh: null, was: null })
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const { change, pushHistory } = useAnnotationsStore.getState()
  const style = (patch: Partial<TextBoxAnnotation>) => { change({ [a.id]: patch }); useUIStore.getState().setStyle('textbox', patch) }
  return (
    <textarea ref={ref} data-object={a.id} data-kind="textbox" data-typing aria-label="תיבת טקסט" dir={isRtl(a) ? 'rtl' : 'ltr'} className="obj typing" spellCheck={false} wrap={a.autoWidth ? 'off' : 'soft'}
      style={{ ...at(a.rect, a.rotation), ...lettering(a), opacity: a.opacity ?? 1, whiteSpace: a.autoWidth ? 'pre' : 'pre-wrap' }}
      value={a.content}
      onChange={e => { if (!pushed.current) { pushed.current = true; pushHistory() } change({ [a.id]: { content: e.target.value } }) }}
      onScroll={e => { e.currentTarget.scrollTop = e.currentTarget.scrollLeft = 0 }}
      // Going to another window is not leaving the box
      onBlur={e => { if (document.activeElement !== e.currentTarget && useEdit.getState().typing === a.id) stopTyping() }}
      onKeyDown={e => {
        if (e.key === 'Escape') { e.stopPropagation(); stopTyping() }
        const key = (e.ctrlKey || e.metaKey) && e.code
        if (key === 'KeyB') { e.preventDefault(); style({ fontWeight: a.fontWeight === 'bold' ? 'normal' : 'bold' }) }
        if (key === 'KeyI') { e.preventDefault(); style({ fontStyle: a.fontStyle === 'italic' ? 'normal' : 'italic' }) }
        if (key === 'KeyU') { e.preventDefault(); style({ textDecoration: a.textDecoration === 'underline' ? 'none' : 'underline' }) }
      }} />
  )
}

const StampView: React.FC<{ a: StampAnnotation }> = ({ a }) => {
  const s = stampLines(a.fontSize), { width: w, height: h } = a.rect
  const box = (inset: number, line: number, r: number) =>
    <rect x={inset} y={inset} width={Math.max(0, w - inset * 2)} height={Math.max(0, h - inset * 2)} rx={r} fill="none" stroke={a.color} strokeWidth={line} />
  return (
    <svg data-object={a.id} data-kind="stamp" className="obj hit" viewBox={`0 0 ${w} ${h}`} style={{ ...at(a.rect, a.rotation), opacity: a.opacity ?? STAMP_OPACITY }}>
      <rect width={w} height={h} fill="transparent" />
      {box(s.outer / 2, s.outer, s.radius)}{box(s.outer + s.gap + s.inner / 2, s.inner, s.radius * 0.5)}
      <text x={w / 2} y={h / 2} dy=".345em" textAnchor="middle" fill={a.color} fontWeight={800} fontSize={a.fontSize} style={{ fontFamily: "'Heebo', sans-serif", direction: a.isHebrew ? 'rtl' : 'ltr' }}>{a.text}</text>
    </svg>
  )
}

/** Drawn a little outside its box, and easy to take hold of however thin it is. */
const Lines: React.FC<{ a: Annotation; box: { x: number; y: number; width: number; height: number }; pad: number; children: React.ReactNode }> = ({ a, box, pad, children }) => {
  const r = { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 }
  return <svg data-object={a.id} data-kind={a.type} className="obj" viewBox={`${r.x} ${r.y} ${r.width} ${r.height}`} style={at(r)}>{children}</svg>
}

const InkView: React.FC<{ a: DrawAnnotation; zoom: number }> = ({ a, zoom }) => {
  const d = useMemo(() => svg(strokePath(a.points)), [a.points])
  const grip = Math.max(a.strokeWidth, 14 / zoom)
  return (
    <Lines a={a} box={around(a.points)} pad={grip / 2 + 1}>
      <path d={d} fill="none" stroke={a.color} strokeWidth={a.strokeWidth} strokeOpacity={a.opacity} strokeLinecap="round" strokeLinejoin="round" />
      <path className="hit line" d={d} fill="none" stroke="transparent" strokeWidth={grip} strokeLinecap="round" strokeLinejoin="round" />
    </Lines>
  )
}

const ShapeView: React.FC<{ a: ShapeAnnotation; zoom: number }> = ({ a, zoom }) => {
  const grip = Math.max(a.strokeWidth, 12 / zoom), pad = grip / 2 + 8
  const line = a.shape === 'line' || a.shape === 'arrow'
  if (line) {
    const [p, q] = ends(a), whole = svg([['M', p], ['L', q]])
    return (
      <Lines a={a} box={around([p, q])} pad={pad + a.strokeWidth * 2}>
        {a.shape === 'arrow' ? <path d={svg(arrowPath(p, q, a.strokeWidth))} fill={a.strokeColor} fillOpacity={a.opacity} />
          : <path d={whole} stroke={a.strokeColor} strokeWidth={a.strokeWidth} strokeOpacity={a.opacity} strokeLinecap="round" />}
        <path className="hit line" d={whole} stroke="transparent" strokeWidth={grip} strokeLinecap="round" />
      </Lines>
    )
  }
  const d = svg(a.shape === 'ellipse' ? ellipsePath(a.rect) : boxPath(a.rect))
  const filled = !!a.fillColor && a.fillColor !== 'transparent'
  return (
    <Lines a={a} box={a.rect} pad={pad}>
      <path d={d} fill={filled ? a.fillColor : 'none'} fillOpacity={a.opacity} stroke={a.strokeWidth ? a.strokeColor : 'none'} strokeWidth={a.strokeWidth} strokeOpacity={a.opacity} strokeLinejoin="miter" />
      <path className={`hit ${filled ? '' : 'line'}`} d={d} fill="transparent" stroke="transparent" strokeWidth={grip} />
    </Lines>
  )
}

const Pin: React.FC<{ a: Of<'sticky'>; zoom: number }> = ({ a, zoom }) => (
  // Never too small for a finger, however far the page is
  <span data-object={a.id} data-kind="sticky" role="button" aria-label={a.content ? `הערה: ${a.content}` : 'הערה'} title={a.content} className="obj hit pin"
    style={{ background: a.color, left: a.position.x, top: a.position.y, width: PIN, height: PIN, transform: zoom < 1.1 ? `scale(${1.1 / zoom})` : undefined }}>
    <Icon name="note" size={16} />
  </span>
)
