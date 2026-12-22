import React, { useRef, useState, useEffect } from 'react'
import { isNative } from '../../native/host'
import { useUIStore, usePick } from '../../store'
import { placeSignature, trimmed } from '../../utils/placeSignature'
import { signatureFrom } from '../../utils/signaturePhoto'
import { Cta, Seg, Toggle } from '../../ui/controls'
import { Sheet } from '../../ui/Sheet'
import { shake } from '../../ui/motion'
import SignatureCanvas from 'react-signature-canvas'

interface Props { onClose: () => void; /** Only to have it for later: there is no page to put it on */ saveOnly?: boolean }
type Mode = 'draw' | 'upload' | 'type'

const CURSIVE_FONTS = ['Dancing Script', 'Pacifico', 'Satisfy', 'Great Vibes', 'Caveat']

export const SignatureModal: React.FC<Props> = ({ onClose, saveOnly }) => {
  const sigPadRef = useRef<SignatureCanvas>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { addToast, savedSignatures, addSavedSignature } = usePick(useUIStore, 'addToast', 'savedSignatures', 'addSavedSignature')
  const [mode, setMode] = useState<Mode>('draw')
  const [typedName, setTypedName] = useState('')
  const [typedFont, setTypedFont] = useState(`'Caveat', cursive`)
  const [uploadedImg, setUploadedImg] = useState<string | null>(null)
  const [photo, setPhoto] = useState<string | null>(null)
  const [noPaper, setNoPaper] = useState(true)
  const [keep, setKeep] = useState(true)
  useEffect(() => {
    let live = true
    setUploadedImg(null)
    if (photo) signatureFrom(photo, noPaper).then(made => { if (live) setUploadedImg(made) }, () => { if (live) { setPhoto(null); addToast('לא ניתן לקרוא את התמונה', 'error') } })
    return () => { live = false }
  }, [photo, noPaper, addToast])
  const drawWrapRef = useRef<HTMLDivElement>(null)
  const [canvasW, setCanvasW] = useState(476)

  // Fit the signing canvas to the modal width (was fixed 476px — a third
  // of the surface was clipped and unreachable on phones)
  useEffect(() => {
    if (mode !== 'draw') return
    const el = drawWrapRef.current
    if (!el) return
    const measure = () => {
      const w = el.clientWidth - 4 // border
      if (w > 40) setCanvasW(w)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [mode])

  useEffect(() => {
    if (isNative) return // the app carries its fonts
    const link = document.createElement('link')
    link.href = 'https://fonts.googleapis.com/css2?family=Caveat:wght@600&family=Dancing+Script:wght@600&family=Pacifico&family=Satisfy&family=Great+Vibes&display=swap'
    link.rel = 'stylesheet'
    document.head.appendChild(link)
    return () => { document.head.removeChild(link) }
  }, [])

  const getSignatureData = (): string | null => {
    if (mode === 'draw') {
      if (!sigPadRef.current || sigPadRef.current.isEmpty()) return null
      return sigPadRef.current.toDataURL('image/png')
    }
    if (mode === 'upload') return uploadedImg
    if (mode === 'type') {
      if (!typedName) return null
      const canvas = document.createElement('canvas')
      canvas.width = 400; canvas.height = 120
      const ctx = canvas.getContext('2d')!
      ctx.clearRect(0, 0, 400, 120)
      ctx.font = `64px ${typedFont}`
      ctx.fillStyle = '#1a2332'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(typedName, 200, 60)
      return canvas.toDataURL('image/png')
    }
    return null
  }

  const apply = async () => {
    const drawn = getSignatureData()
    if (!drawn) { shake(drawWrapRef.current); addToast('עוד אין כאן חתימה', 'warning'); return }
    const { imageData } = await trimmed(drawn).catch(() => ({ imageData: drawn }))
    if (keep || saveOnly) addSavedSignature({ name: typedName.trim() || `חתימה ${savedSignatures.length + 1}`, imageData })
    onClose()
    if (saveOnly) addToast('החתימה נשמרה', 'success')
    else placeSignature(imageData)
  }

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => setPhoto(ev.target?.result as string)
    reader.readAsDataURL(file)
  }

  return (
    <Sheet open onClose={onClose} label="חתימה">
      <h2>חתימה חדשה</h2>
      <Seg<Mode> value={mode} onChange={setMode} options={[{ value: 'draw', label: 'ציור' }, { value: 'upload', label: 'תמונה' }, { value: 'type', label: 'הקלדה' }]} />

          {/* Draw mode */}
          {mode === 'draw' && (
            <div>
              <div ref={drawWrapRef} style={{
                border: '2px dashed var(--color-border)', borderRadius: 10,
                overflow: 'hidden', touchAction: 'none', background: 'white',
                transition: 'border-color 150ms ease',
              }}
                onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.borderColor = 'var(--color-accent)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.borderColor = 'var(--color-border)' }}
              >
                <SignatureCanvas
                  key={canvasW}
                  ref={sigPadRef}
                  penColor="#1a2332"
                  canvasProps={{ width: canvasW, height: 170, className: 'sig-canvas' }}
                />
              </div>
              <button className="btn btn-ghost" style={{ marginTop: 6, fontSize: 12 }}
                onClick={() => sigPadRef.current?.clear()}>
                נקה
              </button>
            </div>
          )}

          {/* Upload mode */}
          {mode === 'upload' && (
            <div>
              <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleUpload} />
              {photo ? (
                <div className="stack" style={{ gap: 12 }}>
                  <span className="sig" style={{ minHeight: 150 }}>{uploadedImg && <img src={uploadedImg} alt="החתימה מהתמונה" style={{ maxHeight: 130 }} />}</span>
                  <div className="ln"><span className="grow"><b style={{ display: 'block' }}>רק הדיו, בלי הנייר</b><span className="m">הרקע של הצילום נעשה שקוף</span></span><Toggle label="רק הדיו, בלי הנייר" checked={noPaper} onChange={setNoPaper} /></div>
                  <button type="button" className="pill" onClick={() => { setPhoto(null); if (fileInputRef.current) fileInputRef.current.value = '' }}>תמונה אחרת</button>
                </div>
              ) : (
                <button className="btn btn-secondary"
                  style={{ width: '100%', justifyContent: 'center', height: 110, flexDirection: 'column', gap: 8 }}
                  onClick={() => fileInputRef.current?.click()}>
                  <svg width="28" height="28" fill="none" stroke="currentColor" viewBox="0 0 24 24" opacity="0.5">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/>
                  </svg>
                  <span>העלה תמונת חתימה</span>
                </button>
              )}
            </div>
          )}

          {/* Type mode */}
          {mode === 'type' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="input"
                value={typedName}
                onChange={e => setTypedName(e.target.value)}
                placeholder="הכנס שם..."
                dir="auto"
                style={{ fontSize: 15 }}
              />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {CURSIVE_FONTS.map(font => (
                  <button key={font} className="btn btn-secondary"
                    style={{
                      fontFamily: `'${font}', cursive`, fontSize: 15, padding: '4px 12px',
                      borderColor: typedFont === `'${font}', cursive` ? 'var(--fg)' : undefined,
                      background: typedFont === `'${font}', cursive` ? 'var(--mint)' : undefined,
                      color: typedFont === `'${font}', cursive` ? 'var(--color-accent)' : undefined,
                    }}
                    onClick={() => setTypedFont(`'${font}', cursive`)}>
                    {typedName || 'חתימה'}
                  </button>
                ))}
              </div>
              {typedName && (
                <div style={{
                  border: '1px solid var(--color-border)', borderRadius: 8,
                  padding: 16, textAlign: 'center',
                  fontFamily: typedFont, fontSize: 48, color: '#1a2332',
                  background: 'white', minHeight: 80,
                }}>
                  {typedName}
                </div>
              )}
            </div>
          )}

          {!saveOnly && <div className="ln"><b>לשמור לפעם הבאה</b><Toggle label="לשמור לפעם הבאה" checked={keep} onChange={setKeep} /></div>}
          <Cta onClick={apply}>{saveOnly ? 'שמירה' : 'הוספה לדף'}</Cta>
    </Sheet>
  )
}
