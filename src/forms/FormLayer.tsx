import React, { memo, useMemo, useSyncExternalStore } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAnnotationsStore, useUIStore } from '../store'
import type { FormField } from '../store/types'
import { keepInView } from '../edit/gestures'
import { fontsVersion, onFonts, styleOf, widthOf } from '../edit/text'
import { cells, look, TICK, upright } from './look'
import { fill, step, writingIn } from './state'

/**
 * The document's own form fields, as fields one can write in. They lie exactly
 * where the form has them and are set as they will be in the file.
 */
export const FormLayer = memo<{ pageIndex: number; naturalWidth: number; naturalHeight: number; zoom: number }>(({ pageIndex, naturalWidth: width, naturalHeight: height, zoom }) => {
  const fields = useAnnotationsStore(useShallow(s => s.formFields.filter(f => f.pageIndex === pageIndex)))
  const open = useUIStore(s => s.activeTool === 'select')
  if (!fields.length) return null
  return (
    <div className="layer fields" data-fields inert={!open} style={{ width, height, transform: `scale(${zoom})`, zIndex: 8 }}>
      {fields.map(f => <Field key={f.id} f={f} />)}
    </div>
  )
})

const Field = memo<{ f: FormField }>(({ f }) => {
  const box = upright(f), name = f.label || f.name
  const fonts = useSyncExternalStore(onFonts, fontsVersion)
  const { text, drop } = useMemo(() => look(f), [f, fonts]) // eslint-disable-line react-hooks/exhaustive-deps
  const style: React.CSSProperties = { left: box.x, top: box.y, width: box.width, height: box.height, transform: f.turn ? `rotate(${f.turn}deg)` : undefined }
  const common = { 'data-field': f.id, 'data-ui': true, title: name, 'aria-label': name, 'aria-required': f.required || undefined }

  if (f.type === 'checkbox' || f.type === 'radio') return (
    <button {...common} type="button" role={f.type} aria-checked={f.value === true} className={`ff ${f.type}`} style={style} onClick={() => { if (f.type === 'checkbox' || !f.value) fill(f, f.type === 'radio' || !f.value) }}>
      {f.value === true && <svg viewBox="0 0 24 24" aria-hidden="true">{f.type === 'radio' ? <circle cx="12" cy="12" r="6" /> : <path d={TICK} />}</svg>}
    </button>
  )

  const s = styleOf(text), said = String(f.value ?? '')
  const lettering: React.CSSProperties = {
    ...style, color: text.color, fontFamily: `'${text.fontFamily}', 'Heebo', sans-serif`, fontSize: text.fontSize, lineHeight: `${s.lineHeight}px`,
    textAlign: text.align as 'left', direction: text.direction as 'rtl', padding: `${f.lines ? s.padY : 0}px ${s.padX}px`,
  }
  const events = {
    onFocus: (e: React.FocusEvent<HTMLElement>) => { writingIn(f.id); keepInView(e.currentTarget) },
    onBlur: () => writingIn(null),
  }
  if (f.type === 'dropdown') return (
    <select {...common} {...events} className="ff" style={lettering} value={said} onChange={e => fill(f, e.target.value)}>
      <option value="" />
      {said && !f.options?.includes(said) && <option>{said}</option>}
      {f.options?.map((o, i) => <option key={i} value={o}>{o}</option>)}
    </select>
  )
  const input = {
    ...common, ...events, value: said, maxLength: f.max || undefined, spellCheck: false, autoComplete: 'off',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => fill(f, e.target.value),
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur() }
      if (e.key === 'Enter' && !f.lines && !e.nativeEvent.isComposing) { e.preventDefault(); step(f.id, e.shiftKey ? -1 : 1) }
    },
  }
  if (f.lines) return <textarea {...input} className="ff" style={lettering} />
  if (!f.cells) return <input {...input} type="text" enterKeyHint="next" className="ff" style={lettering} />

  // While it is written in, the letters are spaced to about where the cells have them
  const cell = box.width / f.cells, letter = widthOf(text, '0')
  return (
    <span className="cells" style={style}>
      <input {...input} type="text" enterKeyHint="next" className="ff" style={{ ...lettering, left: 0, top: 0, width: '100%', height: '100%', transform: undefined, letterSpacing: cell - letter, padding: `0 ${(cell - letter) / 2}px` }} />
      <span aria-hidden="true" style={{ color: text.color, fontFamily: lettering.fontFamily, fontSize: text.fontSize, lineHeight: `${s.lineHeight}px`, top: drop }}>
        {!!f.edge?.width && Array.from({ length: f.cells - 1 }, (_, i) => <b key={i} style={{ left: cell * (i + 1), top: -drop, height: box.height, borderInlineStart: `${f.edge!.width}px solid ${f.edge!.color}` }} />)}
        {cells(f, said).map((c, i) => <i key={i} style={{ left: c.middle }}>{c.letter}</i>)}
      </span>
    </span>
  )
})
