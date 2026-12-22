import React, { useId } from 'react'
import * as m from 'motion/react-m'
import { Icon, type IconName } from './Icon'
import { touch } from './motion'

/** The dark tile under the chosen button. Same `group`, same tile: it glides. */
export const Tile = ({ group }: { group: string }) =>
  <m.span layoutId={group} className="tile" transition={touch} aria-hidden="true" />

export function Seg<T extends string | number | boolean>({ label, value, options, onChange }: {
  label?: string
  value: T
  options: Array<{ value: T; label: React.ReactNode }>
  onChange: (v: T) => void
}) {
  const id = useId()
  const seg = (
    <div className="seg" role="group" aria-label={label}>
      {options.map(o => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.value === value && <Tile group={id} />}{o.label}
        </button>
      ))}
    </div>
  )
  return label ? <div className="stack" style={{ gap: 7 }}><b>{label}</b>{seg}</div> : seg
}

export function Options<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: Array<{ value: T; label: string; desc?: string }>
  onChange: (v: T) => void
}) {
  return (
    <div className="stack">
      <b>{label}</b>
      <div className="stack" role="radiogroup" aria-label={label}>
        {options.map(o => (
          <button key={o.value} type="button" className="opt" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
            <i /><span className="grow"><b>{o.label}</b>{o.desc && <span className="m">{o.desc}</span>}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <button type="button" className="tg" role="switch" aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)} />
)

export const Stepper = ({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) => (
  <div className="step" role="group" aria-label={label}>
    <button type="button" className="ib" aria-label="פחות" disabled={value <= min} onClick={() => onChange(value - 1)}><Icon name="minus" /></button>
    <output><m.span key={value} style={{ display: 'inline-block' }} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={touch}>{value}</m.span></output>
    <button type="button" className="ib" aria-label="עוד אחד" disabled={value >= max} onClick={() => onChange(value + 1)}><Icon name="plus" /></button>
  </div>
)

/** The one wide button of a screen. Fills up while it works. */
export const Cta: React.FC<{ onClick: () => void; disabled?: boolean; busy?: boolean; children: React.ReactNode }> = ({ onClick, disabled, busy, children }) => (
  <button type="button" className="cta" onClick={onClick} disabled={disabled} aria-busy={busy || undefined}><s />{children}</button>
)

export const IconButton: React.FC<{ icon: IconName; label: string; onClick: () => void; disabled?: boolean; on?: boolean; size?: number; className?: string }> =
  ({ icon, label, onClick, disabled, on, size, className = '' }) => (
    <button type="button" className={`ib ${on ? 'on' : ''} ${className}`} aria-label={label} title={label} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={size} />
    </button>
  )
