import React, { useEffect } from 'react'
import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import type { AlignType, HighlightAnnotation, ShapeType, TextBoxAnnotation } from '../store/types'
import { Icon, type IconName } from '../ui/Icon'
import { askLink, linkText } from './link'
import { IconButton, Seg } from '../ui/controls'
import { Sheet } from '../ui/Sheet'
import type { ToolId } from '../tools/catalog'
import { ACTIONS, type Action } from './actions'
import { ColorDot, FontPick, keepCaret, percent, Pictures, Press, SizePick, Slider, Swatches } from './fields'
import { writeDate } from '../utils/hebrewDate'
import { useEdit } from './state'
import { stampSize, STAMP_OPACITY } from './stamp'
import { INKS, MARKERS, PAPERS, STAMPS } from './styles'
import { lineUp, useTarget, type Kind, type Target } from './target'
import { alignOf, styleOf } from './text'

const MARK_KINDS: Array<[HighlightAnnotation['type'], IconName, string]> = [['highlight', 'mark', 'מרקר'], ['underline', 'under', 'קו מתחת'], ['strikethrough', 'strike', 'קו חוצה']]
const SHAPES: Array<[ShapeType, IconName, string]> = [['rect', 'rect', 'מלבן'], ['ellipse', 'oval', 'אליפסה'], ['line', 'line', 'קו'], ['arrow', 'arrow', 'חץ']]
const ALIGNS: Array<[AlignType, IconName, string]> = [['right', 'right', 'לימין'], ['center', 'center', 'לאמצע'], ['left', 'left', 'לשמאל'], ['justify', 'justify', 'לשני הצדדים']]
const HEADS: Record<Kind, string> = {
  textbox: 'טקסט', mark: 'סימון', underline: 'סימון', strikethrough: 'סימון', draw: 'ציור', eraser: 'מחק', shape: 'צורה', redact: 'כיסוי', stamp: 'חותמת', image: 'תמונה', signature: 'חתימה', sticky: 'הערה', mixed: 'כמה אובייקטים',
}

const isMark = (k: Kind | null) => k === 'mark' || k === 'underline' || k === 'strikethrough'
/** Another way of marking: for the marks that are selected, or for the tool. */
function useMarkKind({ kind, objects, set }: Target): [HighlightAnnotation['type'], (k: HighlightAnnotation['type']) => void] {
  const setTool = useUIStore(s => s.setTool)
  return [kind === 'mark' ? 'highlight' : kind as HighlightAnnotation['type'], k => {
    if (!objects.length) return setTool(k)
    // A pale marker makes an unreadable line, and the other way round
    const { styles } = useUIStore.getState()
    set({ type: k, color: styles[k === 'highlight' ? 'mark' : k].color })
  }]
}

const BIU: React.FC<{ t: Target }> = ({ t: { value: v, set } }) => (
  <span className="pics" role="group" aria-label="סגנון האותיות">
    <Press on={v.fontWeight === 'bold'} label="מודגש" onClick={() => set({ fontWeight: v.fontWeight === 'bold' ? 'normal' : 'bold' })}><b style={{ fontWeight: 900 }}>B</b></Press>
    <Press on={v.fontStyle === 'italic'} label="נטוי" onClick={() => set({ fontStyle: v.fontStyle === 'italic' ? 'normal' : 'italic' })}><i style={{ fontFamily: 'serif', fontWeight: 700 }}>I</i></Press>
    <Press on={v.textDecoration === 'underline'} label="קו תחתון" onClick={() => set({ textDecoration: v.textDecoration === 'underline' ? 'none' : 'underline' })}><u style={{ fontWeight: 700 }}>U</u></Press>
  </span>
)
const Align: React.FC<{ t: Target }> = ({ t: { value: v, set } }) =>
  <Pictures label="יישור" value={v.content === undefined ? (v.align === 'start' ? 'right' : v.align) : alignOf(v as TextBoxAnnotation)} options={ALIGNS} onChange={align => set({ align })} />

/** The part of the options that is always in reach: a row, on a PC and on a phone. */
export const OptionsRow: React.FC<{ narrow?: boolean }> = ({ narrow }) => {
  const t = useTarget(), { kind, value: v, set, objects } = t
  const [mark, setMark] = useMarkKind(t)
  if (!kind) return null
  const colors = (label: string, list: Array<[string, string]>, key = 'color', none?: string) => {
    const props = { label, colors: list, value: v[key], onChange: (c: string) => set({ [key]: c }), none }
    return narrow || none ? <ColorDot {...props} /> : <Swatches {...props} />
  }
  return (
    <div className="optrow" {...(narrow ? {} : keepCaret)}>
      {kind === 'textbox' && <>
        {!narrow && <FontPick value={v.fontFamily} onChange={fontFamily => set({ fontFamily })} />}
        <SizePick value={v.fontSize} onChange={fontSize => set({ fontSize })} />
        {narrow ? !objects.length && <Press on={v.fontWeight === 'bold'} label="מודגש" onClick={() => set({ fontWeight: v.fontWeight === 'bold' ? 'normal' : 'bold' })}><b style={{ fontWeight: 900 }}>B</b></Press> : <BIU t={t} />}
        <ColorDot label="צבע הטקסט" colors={INKS} value={v.color} onChange={color => set({ color })} />
        {!narrow && <><Align t={t} /><Today /></>}
      </>}
      {isMark(kind) && <>{(!narrow || !objects.length) && <Pictures label="סוג הסימון" value={mark} options={MARK_KINDS} onChange={setMark} />}{colors('צבע הסימון', mark === 'highlight' ? MARKERS : INKS)}</>}
      {kind === 'draw' && <>{narrow && !objects.length ? <Swatches label="צבע העט" colors={INKS.filter(([c]) => ['#111111', '#1d4ed8', '#d92020'].includes(c))} value={v.color} onChange={color => set({ color })} /> : colors('צבע העט', INKS)}<Widths value={v.strokeWidth} onChange={strokeWidth => set({ strokeWidth })} /></>}
      {kind === 'eraser' && <EraserKind t={t} />}
      {kind === 'shape' && <>{!objects.length && <Pictures label="צורה" value={v.shape} options={SHAPES} onChange={shape => set({ shape })} />}{colors('צבע הקו', INKS, 'strokeColor')}{!narrow && v.shape !== 'line' && v.shape !== 'arrow' && colors('מילוי', PAPERS, 'fillColor', 'בלי מילוי')}</>}
      {kind === 'redact' && <Swatches label="צבע הכיסוי" colors={[['#000000', 'שחור'], ['#ffffff', 'לבן']]} value={v.fillColor} onChange={fillColor => set({ fillColor })} />}
      {kind === 'stamp' && <>{!objects.length && <span className="el stampname" style={{ color: v.color }}>{v.text}</span>}{colors('צבע החותמת', INKS)}</>}
      {kind === 'sticky' && colors('צבע ההערה', MARKERS)}
    </div>
  )
}

/** Three widths to choose from by eye; the exact one is in the panel. */
const Widths: React.FC<{ value: number; onChange: (n: number) => void }> = ({ value, onChange }) => (
  <span className="pics" role="group" aria-label="עובי">
    {([[1.2, 'דק'], [2.5, 'בינוני'], [6, 'עבה']] as const).map(([w, name]) => <Press key={w} on={Math.abs(value - w) < 0.01} label={name} onClick={() => onChange(w)}><i className="nib" style={{ width: 4 + w * 2.2, height: 4 + w * 2.2 }} /></Press>)}
  </span>
)

const EraserKind: React.FC<{ t: Target }> = ({ t: { value: v, set } }) =>
  <Seg value={v.whole} onChange={whole => set({ whole })} options={[{ value: false, label: 'היכן שנוגעים' }, { value: true, label: 'קו שלם' }]} />

const Group: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => <section>{title && <h3>{title}</h3>}{children}</section>

/** Brings a tool up beside the document, also when another one is there. */
function openTool(id: ToolId) {
  const ui = useUIStore.getState()
  ui.setToolboxOpen(false)
  ui.setToolboxCategory(id)
  requestAnimationFrame(() => ui.setToolboxOpen(true))
}

/** Everything that can be set, in the panel on a PC and in the sheet on a phone. */
export const OptionsPanel: React.FC<{ onLeave?: () => void }> = ({ onLeave }) => {
  const t = useTarget(), { kind, value: v, set, objects } = t
  const erase = useUIStore(s => s.styles.redact.erase)
  const [mark, setMark] = useMarkKind(t)
  if (!kind) return null
  const one = objects.length > 0
  const opacity = (min = 0.1, now = v.opacity ?? 1) => <Slider label="אטימות" value={now} min={min} max={1} step={0.05} show={percent} onChange={opacity => set({ opacity })} />
  const turn = one && <Slider label="סיבוב" value={v.rotation ?? 0} min={-180} max={180} show={n => `${Math.round(n)}°`} onChange={rotation => set({ rotation })} />
  return (
    <div className="options-panel" {...keepCaret}>
      <h2>{HEADS[kind]}{objects.length > 1 && <small> · {objects.length}</small>}</h2>

      {kind === 'textbox' && <>
        <Group>
          <FontPick value={v.fontFamily} onChange={fontFamily => set({ fontFamily })} />
          <div className="ln wrap"><SizePick value={v.fontSize} onChange={fontSize => set({ fontSize })} /><BIU t={t} /></div>
          <Swatches label="צבע הטקסט" colors={INKS} value={v.color} onChange={color => set({ color })} />
        </Group>
        <Group title="פסקה">
          <Align t={t} />
          <Seg value={v.direction} onChange={direction => set({ direction })} options={[{ value: 'auto', label: 'כיוון לפי השפה' }, { value: 'rtl', label: 'ימין' }, { value: 'ltr', label: 'שמאל' }]} />
          <Slider label="גובה שורה" value={v.lineHeight ?? 1.4} min={0.8} max={3} step={0.05} show={n => n.toFixed(2)} onChange={lineHeight => set({ lineHeight })} />
          <Slider label="ריווח אותיות" value={v.letterSpacing ?? 0} min={-2} max={12} step={0.25} onChange={letterSpacing => set({ letterSpacing })} />
        </Group>
        <Group title="התיבה">
          <Row label="רקע"><Swatches label="רקע" colors={PAPERS} value={v.backgroundColor ?? 'transparent'} none="בלי רקע" onChange={backgroundColor => set({ backgroundColor })} /></Row>
          <Slider label="מסגרת" value={v.borderWidth ?? 0} min={0} max={8} step={0.5} onChange={borderWidth => set({ borderWidth })} />
          {v.borderWidth > 0 && <Row label="צבע המסגרת"><Swatches label="צבע המסגרת" colors={INKS} value={v.borderColor ?? '#000000'} onChange={borderColor => set({ borderColor })} /></Row>}
          {(v.borderWidth > 0 || styleOf(v as TextBoxAnnotation).background) && <Slider label="עיגול פינות" value={v.borderRadius ?? 0} min={0} max={40} onChange={borderRadius => set({ borderRadius })} />}
          <Slider label="שוליים פנימיים" value={v.padding ?? 7} min={0} max={40} onChange={padding => set({ padding })} />
          {turn}{opacity()}
        </Group>
      </>}

      {isMark(kind) && <Group>
        <Seg value={mark} onChange={setMark} options={MARK_KINDS.map(([value, , label]) => ({ value, label }))} />
        <Swatches label="צבע הסימון" colors={mark === 'highlight' ? MARKERS : INKS} value={v.color} onChange={color => set({ color })} />
        {opacity()}
      </Group>}

      {kind === 'draw' && <Group>
        <Swatches label="צבע העט" colors={INKS} value={v.color} onChange={color => set({ color })} />
        <svg className="sample" viewBox="0 0 240 56" aria-hidden="true"><path d="M20 36C60 4 84 4 112 28s60 24 108-8" fill="none" stroke={v.color} strokeOpacity={v.opacity} strokeWidth={v.strokeWidth} strokeLinecap="round" /></svg>
        <Slider label="עובי" value={v.strokeWidth} min={0.5} max={24} step={0.5} onChange={strokeWidth => set({ strokeWidth })} />
        {opacity()}
        {!one && <p className="m">עם Shift הקו יוצא ישר.</p>}
      </Group>}

      {kind === 'eraser' && <Group>
        <EraserKind t={t} />
        <Slider label="גודל" value={v.size} min={6} max={80} onChange={size => set({ size })} />
        <p className="m">מוחק ציורים וסימונים. טקסט, תמונות וחתימות מוחקים בבחירה ו־Delete.</p>
      </Group>}

      {kind === 'shape' && <Group>
        {(!one || v.shape === 'rect' || v.shape === 'ellipse')
          ? <Pictures label="צורה" value={v.shape} options={one ? SHAPES.slice(0, 2) : SHAPES} onChange={shape => set({ shape })} />
          : <Pictures label="צורה" value={v.shape} options={SHAPES.slice(2)} onChange={shape => set({ shape })} />}
        <Row label="קו"><Swatches label="צבע הקו" colors={INKS} value={v.strokeColor} onChange={strokeColor => set({ strokeColor })} /></Row>
        {v.shape !== 'line' && v.shape !== 'arrow' && <Row label="מילוי"><Swatches label="מילוי" colors={PAPERS} value={v.fillColor} none="בלי מילוי" onChange={fillColor => set({ fillColor })} /></Row>}
        <Slider label="עובי הקו" value={v.strokeWidth} min={v.fillColor === 'transparent' || v.shape === 'line' || v.shape === 'arrow' ? 0.5 : 0} max={16} step={0.5} onChange={strokeWidth => set({ strokeWidth })} />
        {opacity()}
        {!one && <p className="m">עם Shift יוצאים ריבוע, עיגול, או קו בזווית ישרה.</p>}
      </Group>}

      {kind === 'redact' && <Group>
        <Swatches label="צבע הכיסוי" colors={[['#000000', 'שחור'], ['#ffffff', 'לבן']]} value={v.fillColor} onChange={fillColor => set({ fillColor })} />
        <Seg value={erase} onChange={erase => useUIStore.getState().setStyle('redact', { erase })} options={[{ value: true, label: 'מחיקה מהקובץ' }, { value: false, label: 'הסתרה בלבד' }]} />
        <p className="m">{erase ? 'מה שמתחת לכיסויים לא יהיה בקובץ שנשמר. בשביל זה דף עם כיסוי נשמר כתמונה, ולא יהיה אפשר לסמן בו טקסט.' : 'הכיסויים מסתירים למראה בלבד. מה שמתחתיהם נשאר בקובץ, ומי שמחפש ימצא אותו.'}</p>
        <button type="button" className="pill" onClick={() => { onLeave?.(); openTool('hide') }}><Icon name="search" />מציאת פרטים אישיים</button>
      </Group>}

      {kind === 'stamp' && <StampOptions t={t}>{turn}{one && opacity(0.1, v.opacity ?? STAMP_OPACITY)}</StampOptions>}

      {kind === 'image' && <Group>
        {opacity()}
        <Slider label="עיגול פינות" value={v.cornerRadius ?? 0} min={0} max={Math.round(Math.min(v.rect.width, v.rect.height) / 2)} onChange={cornerRadius => set({ cornerRadius })} />
        {turn}
        {Math.abs(v.rect.height / v.rect.width / (v.naturalRatio || 1) - 1) > 0.01 && <button type="button" className="pill" onClick={() => set({ rect: { ...v.rect, height: v.rect.width * v.naturalRatio } })}>חזרה לפרופורציות של התמונה</button>}
      </Group>}
      {kind === 'signature' && <Group>{opacity()}{turn}</Group>}
      {kind === 'sticky' && <Group><Swatches label="צבע ההערה" colors={MARKERS} value={v.color} onChange={color => set({ color })} /></Group>}

      {objects.length === 1 && LEADS.includes(kind) && <Group title="קישור"><Leads link={v.link} set={link => set({ link })} /></Group>}
      {objects.length > 1 && <Group title="יישור זה לזה">
        <span className="pics wide">
          {([['right', 'alignRight', 'לימין'], ['center', 'alignCenter', 'לאמצע הרוחב'], ['left', 'alignLeft', 'לשמאל'], ['top', 'alignTop', 'למעלה'], ['middle', 'alignMiddle', 'לאמצע הגובה'], ['bottom', 'alignBottom', 'למטה']] as const)
            .map(([how, icon, label]) => <IconButton key={how} icon={icon} label={label} size={20} onClick={() => lineUp(objects, how)} />)}
        </span>
      </Group>}
      {one && <Arrange />}
    </div>
  )
}

const LEADS: Kind[] = ['textbox', 'mark', 'underline', 'strikethrough', 'shape', 'stamp', 'image']
/** Where a press on the object leads, once the file is saved. */
const Leads: React.FC<{ link?: string; set: (link: string | undefined) => void }> = ({ link, set }) => {
  const pageOrder = usePDFStore(s => s.pageOrder)
  const ask = async () => { const to = await askLink(link); if (to) set(to) }
  return (
    <div className="row">
      <button type="button" className="pill grow" onClick={ask} style={{ minWidth: 0 }}><Icon name="link" size={18} /><span className="el" dir="auto">{link ? linkText(link, pageOrder) : 'הוספת קישור'}</span></button>
      {link && <IconButton icon="trash" label="הסרת הקישור" size={20} onClick={() => set(undefined)} />}
    </div>
  )
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => <div className="stack" style={{ gap: 6 }}><span>{label}</span>{children}</div>

const StampOptions: React.FC<{ t: Target; children: React.ReactNode }> = ({ t: { value: v, set, objects }, children }) => {
  // The frame fits the words, around the same middle
  const say = (text: string) => {
    const isHebrew = !/^[\x00-\x7f]*$/.test(text)
    if (!objects.length) return set({ text, isHebrew })
    const { width, height } = stampSize(text, v.fontSize), r = v.rect
    set({ text, isHebrew, rect: { x: r.x + (r.width - width) / 2, y: r.y + (r.height - height) / 2, width, height } })
  }
  return (
    <Group>
      <div className="stamps" role="group" aria-label="חותמות מוכנות" style={{ color: v.color }}>
        {STAMPS.map(s => <button key={s} type="button" aria-pressed={s === v.text} onClick={() => say(s)}>{s}</button>)}
      </div>
      <input className="t" aria-label="טקסט אחר לחותמת" placeholder="טקסט אחר" value={STAMPS.includes(v.text) ? '' : v.text} onChange={e => say(e.target.value || 'אושר')} maxLength={40} />
      <Swatches label="צבע החותמת" colors={INKS} value={v.color} onChange={color => set({ color })} />
      {children}
    </Group>
  )
}

const Do: React.FC<{ id: Action; ids: string[] }> = ({ id, ids }) => {
  const a = ACTIONS[id]
  return <IconButton icon={a.icon} label={a.label} size={20} onClick={() => a.run(ids)} />
}
const Arrange: React.FC = () => {
  const ids = useAnnotationsStore(s => s.selectedIds)
  return (
    <Group title="סידור">
      <span className="pics wide">{(['front', 'forward', 'backward', 'back', 'duplicate', 'remove'] as const).map(id => <Do key={id} id={id} ids={ids} />)}</span>
    </Group>
  )
}

/** On a phone, what can be done with the chosen object stays by the thumb. */
export const ObjectRow: React.FC = () => {
  const ids = useAnnotationsStore(s => s.selectedIds), typing = useEdit(s => !!s.typing)
  return <span className="pics" {...(typing ? keepCaret : {})}>{typing ? <Today /> : <Do id="duplicate" ids={ids} />}<Do id="remove" ids={ids} /></span>
}

/** While writing: the date of today where the caret is, in the calendar chosen in the settings. */
const Today: React.FC = () => {
  const typing = useEdit(s => !!s.typing), calendar = useUIStore(s => s.dateFormat)
  return typing ? <IconButton icon="calendar" label="התאריך של היום" size={20} onClick={() => document.execCommand('insertText', false, writeDate(new Date(), calendar))} /> : null
}

/** On a phone they come up in a sheet. */
export const OptionsSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { kind } = useTarget()
  // What was open belonged to something else
  useEffect(() => { if (!kind) onClose() }, [kind]) // eslint-disable-line react-hooks/exhaustive-deps
  return <Sheet open={open && !!kind} onClose={onClose} label="הגדרות כלי"><OptionsPanel onLeave={onClose} /></Sheet>
}

/** On a PC the options lie over the canvas, in one place, until they are put away. */
export const OptionsCard: React.FC = () => {
  const open = useUIStore(s => s.rightPanelOpen), setOpen = useUIStore(s => s.setRightPanelOpen)
  const { kind } = useTarget()
  if (!open || !kind) return null
  return (
    <aside data-ui className="props no-print" aria-label="הגדרות הכלי">
      <IconButton icon="x" label="הסתרת ההגדרות" size={18} onClick={() => setOpen(false)} />
      <OptionsPanel />
    </aside>
  )
}
