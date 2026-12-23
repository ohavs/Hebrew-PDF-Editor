import React, { useState } from 'react'
import { usePDF } from '../../hooks/usePDF'
import { usePDFStore, useUIStore, useAnnotationsStore, usePick } from '../../store'
import { Cta, Seg } from '../../ui/controls'
import { PAGE_PRESETS, createBlankPdf, mmToPoints, pointsToMm } from '../../utils/blankDoc'

const BACKGROUNDS: Array<{ id: string; label: string; hex: string }> = [
  { id: 'white', label: 'לבן', hex: '#ffffff' },
  { id: 'cream', label: 'שמנת', hex: '#fdf6e3' },
  { id: 'grey',  label: 'אפור בהיר', hex: '#f1f5f9' },
  { id: 'navy',  label: 'כחול כהה', hex: '#0f172a' },
]

/**
 * Entry point of the authoring area: choose a page and get real blank pages.
 * From there the whole editor — every tool, every export path — applies as-is,
 * because a created document is just a PDF like any other.
 */
export const NewDocumentPanel: React.FC = () => {
  const { loadPDF } = usePDF()
  const { addToast, setEditing } = usePick(useUIStore, 'addToast', 'setEditing')
  const [presetId, setPresetId] = useState('a4')
  const [landscape, setLandscape] = useState(false)
  const [count, setCount] = useState('1')
  const [background, setBackground] = useState('#ffffff')
  const [customW, setCustomW] = useState('')
  const [customH, setCustomH] = useState('')
  const [busy, setBusy] = useState(false)

  const preset = PAGE_PRESETS.find(p => p.id === presetId)!
  const custom = presetId === 'custom'
  const baseW = custom ? mmToPoints(parseFloat(customW) || 0) : preset.width
  const baseH = custom ? mmToPoints(parseFloat(customH) || 0) : preset.height
  const width = landscape ? baseH : baseW
  const height = landscape ? baseW : baseH
  const valid = width > 20 && height > 20

  const create = async () => {
    if (!valid) { addToast('הזן מידות תקינות', 'warning'); return }
    setBusy(true)
    try {
      const bytes = await createBlankPdf({
        width, height,
        count: parseInt(count) || 1,
        background,
      })
      // A new document starts with an empty object layer, or the previous
      // document's annotations would land on top of it
      useAnnotationsStore.setState({ annotations: [], formFields: [], past: [], future: [], selectedIds: [], selectedId: null })
      if (await loadPDF(bytes.buffer as ArrayBuffer, { name: 'מסמך חדש.pdf', preserveAnnotations: true })) { usePDFStore.setState({ authored: true }); setEditing(true) }
    } catch (e) {
      console.error(e)
      addToast('שגיאה ביצירת המסמך', 'error')
    } finally { setBusy(false) }
  }

  return (
    <div className="stack" style={{ width: 'min(480px, 100%)', padding: 16, gap: 16 }}>
      <h2>מסמך חדש</h2>
      <div className="stack" style={{ gap: 7 }}><b>גודל דף</b>
        <div className="sizes" role="group" aria-label="גודל דף">
          {[...PAGE_PRESETS, { id: 'custom', label: 'אחר', width: 0, height: 0 }].map(p => {
            // To scale with one another, so that A3 is seen to be twice A4
            const w = p.width || 595, h = p.height || 842, k = 62 / 1224
            return (
              <button key={p.id} type="button" aria-pressed={p.id === presetId} onClick={() => setPresetId(p.id)}>
                <span><i className={p.width ? '' : 'own'} style={{ width: (landscape ? h : w) * k, height: (landscape ? w : h) * k, background: p.id === presetId ? background : undefined }} /></span>{p.label}
              </button>
            )
          })}
        </div>
      </div>
      {custom && (
        <div className="row">
          {([['רוחב (מ״מ)', customW, setCustomW, '210'], ['גובה (מ״מ)', customH, setCustomH, '297']] as const).map(([label, value, set, hint]) => (
            <label key={label} className="stack grow" style={{ gap: 6 }}><b>{label}</b>
              <input className="t" value={value} inputMode="decimal" dir="ltr" placeholder={hint} onChange={e => set(e.target.value.replace(/[^\d.]/g, ''))} style={{ textAlign: 'center' }} /></label>
          ))}
        </div>
      )}
      <Seg<boolean> label="כיוון" value={landscape} onChange={setLandscape} options={[{ value: false, label: 'לאורך' }, { value: true, label: 'לרוחב' }]} />
      <div className="ln"><b>רקע</b>
        <span className="row" style={{ gap: 9 }}>
          {BACKGROUNDS.map(b => (
            <button key={b.id} type="button" className="sw" aria-label={b.label} title={b.label} aria-pressed={background === b.hex}
              style={{ background: b.hex }} onClick={() => setBackground(b.hex)} />
          ))}
          <input type="color" className="sw" aria-label="צבע רקע מותאם" value={background} onChange={e => setBackground(e.target.value)} />
        </span>
      </div>
      <label className="ln"><b>מספר עמודים</b>
        <input className="t" value={count} inputMode="numeric" dir="ltr" style={{ width: 96, textAlign: 'center' }}
          onChange={e => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
      <span className="m" style={{ textAlign: 'center' }}>
        {valid ? `${Math.round(pointsToMm(width))} × ${Math.round(pointsToMm(height))} מ״מ` : 'צריך רוחב וגובה תקינים'}
      </span>
      <Cta onClick={create} busy={busy} disabled={busy || !valid}>{busy ? 'יוצר…' : 'צור מסמך'}</Cta>
    </div>
  )
}
