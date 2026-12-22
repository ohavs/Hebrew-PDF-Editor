import React, { useId, useRef, useState } from 'react'
import { HexColorInput, HexColorPicker } from 'react-colorful'
import { Icon, type IconName } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { ensureAnnotationFonts, FONT_SIZES } from '../utils/textUtils'
import { solid } from './styles'

/** Pressing a button of the options does not take the caret out of the text. */
export const keepCaret = { onMouseDown: (e: React.MouseEvent) => { if (!(e.target as Element).closest('input, textarea, select')) e.preventDefault() } }

type Colors = Array<[string, string]>

export const Swatches: React.FC<{ label: string; colors: Colors; value: string; onChange: (c: string) => void; none?: string }> = ({ label, colors, value, onChange, none }) => {
  const own = useRef<HTMLButtonElement>(null)
  const [picking, setPicking] = useState(false)
  const now = value === 'transparent' || !value ? 'transparent' : solid(value).toLowerCase()
  const listed = now === 'transparent' || colors.some(([c]) => c === now)
  return (
    <span className="swatches" role="group" aria-label={label}>
      {none && <button type="button" className="sw none" aria-label={none} title={none} aria-pressed={now === 'transparent'} onClick={() => onChange('transparent')} />}
      {colors.map(([c, name]) => <button key={c} type="button" className="sw" aria-label={name} title={name} aria-pressed={now === c} style={{ background: c }} onClick={() => onChange(c)} />)}
      <button ref={own} type="button" className="sw any" aria-label={`${label}: צבע אחר`} title="צבע אחר" aria-pressed={!listed} aria-expanded={picking} style={listed ? undefined : { background: now }} onClick={() => setPicking(p => !p)} />
      {picking && <Popover anchor={own.current!} onClose={() => setPicking(false)} label="צבע אחר"><Picker value={now === 'transparent' ? '#ffffff' : now} onChange={onChange} /></Popover>}
    </span>
  )
}

const Picker: React.FC<{ value: string; onChange: (c: string) => void }> = ({ value, onChange }) => (
  <div className="stack" style={{ width: 216 }}>
    <HexColorPicker color={value} onChange={onChange} style={{ width: '100%', height: 170 }} />
    <div className="row"><span className="sw" style={{ background: value }} /><HexColorInput className="t grow" prefixed color={value} onChange={onChange} aria-label="קוד הצבע" dir="ltr" style={{ minHeight: 40 }} /></div>
  </div>
)

/** The colour in use; pressing it opens the rest. For where there is room for one. */
export const ColorDot: React.FC<React.ComponentProps<typeof Swatches>> = props => {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const empty = props.value === 'transparent' || !props.value
  return (
    <>
      <button ref={ref} type="button" className="ib dot" aria-label={props.label} title={props.label} aria-expanded={open} onClick={() => setOpen(o => !o)}><i className={empty ? 'none' : ''} style={empty ? undefined : { background: solid(props.value) }} /></button>
      {open && <Popover anchor={ref.current!} onClose={() => setOpen(false)} label={props.label}><div className="dots"><Swatches {...props} /></div></Popover>}
    </>
  )
}

export const Slider: React.FC<{ label: string; value: number; min: number; max: number; step?: number; show?: (v: number) => string; onChange: (v: number) => void }> = ({ label, value, min, max, step = 1, show = String, onChange }) => {
  const id = useId()
  return (
    <div className="slide">
      <label htmlFor={id}>{label}</label><output dir="ltr">{show(value)}</output>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)}
        style={{ '--at': `${Math.max(0, Math.min(100, (value - min) / (max - min) * 100))}%` } as React.CSSProperties} />
    </div>
  )
}
export const percent = (v: number) => `${Math.round(v * 100)}%`

export const Press: React.FC<{ on: boolean; label: string; onClick: () => void; children: React.ReactNode }> = ({ on, label, onClick, children }) => (
  <button type="button" className={`ib press ${on ? 'on' : ''}`} aria-label={label} title={label} aria-pressed={on} onClick={onClick}>{children}</button>
)

/** One out of a few, each a small picture. */
export function Pictures<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, IconName, string]>; onChange: (v: T) => void }) {
  return (
    <span className="pics" role="group" aria-label={label}>
      {options.map(([v, icon, name]) => <Press key={v} on={v === value} label={name} onClick={() => onChange(v)}><Icon name={icon} size={20} /></Press>)}
    </span>
  )
}

export const FONTS: Array<[string, string]> = [
  ['Heebo', 'Heebo'], ['Assistant', 'Assistant'], ['Rubik', 'Rubik'], ['Noto Sans Hebrew', 'Noto Sans'], ['Frank Ruhl Libre', 'פרנק־ריהל'], ['David Libre', 'דוד'],
  ['Arial', 'Arial'], ['Times New Roman', 'Times New Roman'],
]

export const FontPick: React.FC<{ value: string; onChange: (f: string) => void }> = ({ value, onChange }) => {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const list: Array<[string, string]> = FONTS.some(([f]) => f === value) ? FONTS : [[value, value], ...FONTS]
  return (
    <>
      <button ref={ref} type="button" className="pickfont" aria-label={`גופן: ${value}`} aria-expanded={open} onClick={() => { ensureAnnotationFonts(); setOpen(o => !o) }}>
        <span className="el" style={{ fontFamily: `'${value}'` }}>{list.find(([f]) => f === value)![1]}</span><Icon name="down2" size={16} />
      </button>
      {open && (
        <Popover anchor={ref.current!} onClose={() => setOpen(false)} label="גופן">
          <div className="fonts" role="listbox" aria-label="גופן">
            {list.map(([f, name]) => (
              <button key={f} type="button" role="option" aria-selected={f === value} onClick={() => { onChange(f); setOpen(false) }} style={{ fontFamily: `'${f}'` }}>
                <span>אבגד הוז</span><small>{name}</small>{f === value && <Icon name="check" size={18} />}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  )
}

export const SizePick: React.FC<{ value: number; onChange: (n: number) => void }> = ({ value, onChange }) => {
  const [typed, setTyped] = useState<string | null>(null)
  const now = Math.round(value * 10) / 10
  const done = () => { const n = parseFloat(typed ?? ''); if (n > 0) onChange(Math.max(4, Math.min(400, n))); setTyped(null) }
  return (
    <span className="size" role="group" aria-label="גודל האותיות">
      <button type="button" className="ib" aria-label="הקטנת האותיות" title="הקטנת האותיות" onClick={() => onChange([...FONT_SIZES].reverse().find(n => n < now) ?? Math.max(4, now - 1))}><Icon name="minus" size={18} /></button>
      <input inputMode="decimal" aria-label="גודל" dir="ltr" value={typed ?? String(now)} onFocus={e => { setTyped(String(now)); e.target.select() }} onChange={e => setTyped(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      <button type="button" className="ib" aria-label="הגדלת האותיות" title="הגדלת האותיות" onClick={() => onChange(FONT_SIZES.find(n => n > now) ?? now + 8)}><Icon name="plus" size={18} /></button>
    </span>
  )
}
