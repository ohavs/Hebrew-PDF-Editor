import React from 'react'
import { useUIStore } from '../../store'
import { HEBREW_FONTS } from '../../utils/textUtils'
import { IconButton } from '../../ui/controls'
import { EDIT_TOOLS } from './tools'

const MARKS: Array<[string, string]> = [
  ['rgba(255,235,59,0.45)', 'צהוב'], ['rgba(76,175,80,0.35)', 'ירוק'], ['rgba(233,30,99,0.3)', 'ורוד'], ['rgba(33,150,243,0.3)', 'כחול'],
]
const INKS: Array<[string, string]> = [['#111111', 'שחור'], ['#1d4ed8', 'כחול'], ['#ef4444', 'אדום'], ['#2f8a25', 'ירוק']]

const Swatches: React.FC<{ colors: Array<[string, string]>; value: string; onChange: (c: string) => void }> = ({ colors, value, onChange }) => (
  <span className="row" style={{ gap: 8 }} role="group" aria-label="צבע">
    {colors.map(([c, name]) => (
      <button key={c} type="button" className="sw" aria-label={name} title={name} aria-pressed={value === c}
        style={{ background: c.startsWith('rgba') ? c.replace(/[\d.]+\)$/, '.85)') : c }} onClick={() => onChange(c)} />
    ))}
  </span>
)

/** What the chosen tool needs at hand: its colours, or what to do with it. */
export const ToolContext: React.FC = () => {
  const s = useUIStore()
  const hint = <span className="el">{EDIT_TOOLS[s.activeTool]?.hint ?? EDIT_TOOLS.select.hint}</span>
  switch (s.activeTool) {
    case 'highlight': case 'underline': case 'strikethrough':
      return <><Swatches colors={MARKS} value={s.highlightColor} onChange={s.setHighlightColor} /><span className="desktop-only grow">{hint}</span></>
    case 'draw':
      return <><Swatches colors={INKS} value={s.drawColor} onChange={s.setDrawColor} /><span className="desktop-only grow">{hint}</span></>
    case 'text':
      return <>
        <select aria-label="גופן" value={s.textFont} onChange={e => s.setTextFont(e.target.value)} style={{ maxWidth: 130 }}>
          {HEBREW_FONTS.map(f => { const name = typeof f === 'string' ? f : (f as { name: string }).name; return <option key={name} value={name}>{name}</option> })}
        </select>
        <select aria-label="גודל" value={s.textSize} onChange={e => s.setTextSize(+e.target.value)}>
          {[...new Set([s.textSize, 10, 12, 14, 16, 18, 20, 24, 32, 48, 72])].sort((a, b) => a - b).map(n => <option key={n}>{n}</option>)}
        </select>
        <button type="button" className={`ib ${s.textBold ? 'on' : ''}`} aria-label="מודגש" aria-pressed={s.textBold} onClick={() => s.setTextBold(!s.textBold)} style={{ fontWeight: 800, fontSize: 18 }}>B</button>
        <span className="desktop-only grow">{hint}</span>
      </>
    default: return hint
  }
}

export const SettingsButton: React.FC<{ label: string; on?: boolean; onClick: () => void }> = props => <IconButton icon="sliders" {...props} />
