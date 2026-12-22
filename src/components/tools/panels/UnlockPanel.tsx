import React, { useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import { PDFDocument } from 'pdf-lib'
import { useUIStore, usePick } from '../../../store'
import { usePDF } from '../../../hooks/usePDF'
import { downloadBlob } from '../../../utils/pdfExport'
import { PasswordError, unlock } from '../../../utils/lock'
import { askFileName } from '../../ui/PromptDialog'
import {
  InfoBar, FilePicker, FileRow, PrimaryButton, ToolSide, GhostButton, renderPageCanvas,
} from '../toolsShared'

/** High enough that print output still looks sharp. */
const RENDER_SCALE = 2

type Status = { kind: 'idle' | 'needs-password' | 'wrong-password' }

export const UnlockPanel: React.FC = () => {
  const { addToast } = usePick(useUIStore, 'addToast')
  const { loadPDF } = usePDF()
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })

  /** For a file that cannot be taken apart: a new one made of what its pages look like. */
  const picturesOf = async (bytes: Uint8Array) => {
    const base = import.meta.env.BASE_URL || '/'
    const src = await pdfjsLib.getDocument({
      data: bytes,
      password: password || undefined,
      cMapUrl: `${base}cmaps/`, cMapPacked: true,
      standardFontDataUrl: `${base}standard_fonts/`,
      disableFontFace: true, useSystemFonts: false,
    }).promise
    const out = await PDFDocument.create()
    for (let i = 1; i <= src.numPages; i++) {
      setProgress(`עמוד ${i} מתוך ${src.numPages}`)
      const canvas = await renderPageCanvas(src, i, RENDER_SCALE)
      const jpeg = canvas.toDataURL('image/jpeg', 0.92)
      const img = await out.embedJpg(Uint8Array.from(atob(jpeg.split(',')[1]), c => c.charCodeAt(0)))
      const page = out.addPage([canvas.width / RENDER_SCALE, canvas.height / RENDER_SCALE])
      page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
      canvas.width = 0
    }
    src.destroy()
    addToast('הקובץ נבנה מחדש מתמונות של הדפים, ולכן אי אפשר לחפש בו טקסט', 'info')
    return out.save()
  }

  const open = async (then: 'download' | 'open') => {
    if (!file) return
    setBusy(true)
    setStatus({ kind: 'idle' })
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const saved = await unlock(bytes, password).catch(e => {
        if (e instanceof PasswordError) throw e
        console.warn('taken as pictures', e)
        return picturesOf(bytes)
      })

      const baseName = file.name.replace(/\.pdf$/i, '')
      if (then === 'open') {
        await loadPDF(saved.slice().buffer as ArrayBuffer, { name: `${baseName}-ללא-הגנה.pdf`, made: true })
        setFile(null)
        setPassword('')
        window.location.hash = '#/editor'
        return
      }
      const outName = await askFileName(`${baseName}-ללא-הגנה.pdf`, '.pdf')
      if (!outName) return
      await downloadBlob(saved, outName)
      addToast('הקובץ נשמר ללא הגנה', 'success')
      setFile(null)
      setPassword('')
    } catch (e: any) {
      console.error(e)
      if (e instanceof PasswordError || e?.name === 'PasswordException') {
        // The message belongs next to the field it is about, not floating over
        // the page — the input already says what is wrong and where to fix it
        setStatus({ kind: password ? 'wrong-password' : 'needs-password' })
        document.getElementById('unlock-password')?.focus()
      } else {
        addToast('שגיאה בהסרת ההגנה', 'error')
      }
    } finally { setBusy(false); setProgress('') }
  }

  return (
    <div className="panel">
      <InfoBar text="מסיר סיסמה והגבלות (הדפסה, העתקה) מקובץ שיש לך גישה אליו. התוכן נשאר כמו שהוא." />

      <FilePicker accept=".pdf" label="בחר קובץ מוגן" onPick={fs => { setFile(fs[0] || null); setStatus({ kind: 'idle' }) }} />
      {file && <FileRow name={file.name} size={file.size} onRemove={() => { setFile(null); setPassword(''); setStatus({ kind: 'idle' }) }} />}

      <ToolSide>
        <div>
          <label className="label" htmlFor="unlock-password">סיסמה (אם הקובץ דורש אותה)</label>
          <input
            id="unlock-password"
            className="t"
            type="password"
            value={password}
            onChange={e => { setPassword(e.target.value); setStatus({ kind: 'idle' }) }}
            placeholder="השאר ריק אם הקובץ נפתח ללא סיסמה"
            dir="ltr"
            style={{ width: '100%', textAlign: 'center' }}
          />
          {status.kind !== 'idle' && (
            <div role="alert" style={{ fontSize: 14, fontWeight: 600, color: 'var(--red)', marginTop: 8 }}>
              {status.kind === 'wrong-password'
                ? 'הסיסמה שגויה — נסה שוב'
                : 'הקובץ מוגן בסיסמה. הזן אותה כדי להמשיך'}
            </div>
          )}
        </div>
        <PrimaryButton onClick={() => open('download')} busy={busy} disabled={busy || !file}>
          {busy ? progress || 'מסיר הגנה…' : 'הסר הגנה והורד'}
        </PrimaryButton>
        <GhostButton onClick={() => open('open')} disabled={busy || !file}>
          פתח בעורך
        </GhostButton>
      </ToolSide>
    </div>
  )
}
