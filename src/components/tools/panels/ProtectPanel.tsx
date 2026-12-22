import React, { useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { useEditedBytes } from '../../../hooks/usePageOps'
import { downloadBlob } from '../../../utils/pdfExport'
import { lock } from '../../../utils/lock'
import { askFileName } from '../../ui/PromptDialog'
import { EmptyHint, InfoBar, PrimaryButton, ToolSide } from '../toolsShared'

export const ProtectPanel: React.FC = () => {
  const { pdfDoc, fileName } = usePick(usePDFStore, 'pdfDoc', 'fileName')
  const { addToast } = usePick(useUIStore, 'addToast')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const getEdited = useEditedBytes()

  if (!pdfDoc) return <EmptyHint />

  const close = async () => {
    const outName = await askFileName(`${fileName.replace(/\.pdf$/i, '')}-מוגן.pdf`, '.pdf')
    if (!outName) return
    setBusy(true)
    try {
      await downloadBlob(await lock(await getEdited({ withDecorations: true }), password), outName)
      addToast('הקובץ נשמר עם סיסמה', 'success')
      setPassword('')
    } catch (e) {
      console.error(e)
      addToast('שגיאה בהוספת הסיסמה', 'error')
    } finally { setBusy(false) }
  }

  return (
    <ToolSide>
      <InfoBar text="נוצר עותק שנפתח רק עם הסיסמה, בכל תוכנת PDF. הקובץ המקורי לא משתנה." />
      <div>
        <label className="label" htmlFor="new-password">סיסמה</label>
        {/* Seen while it is typed: a slip here locks the file for good */}
        <input id="new-password" className="t" value={password} onChange={e => setPassword(e.target.value)} dir="auto"
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} style={{ textAlign: 'center' }}
          onKeyDown={e => { if (e.key === 'Enter' && password.trim() && !busy) close() }} />
      </div>
      <InfoBar text="כדאי לשמור את הסיסמה במקום בטוח. אין דרך לפתוח את הקובץ בלעדיה." />
      <PrimaryButton onClick={close} busy={busy} disabled={busy || !password.trim()}>{busy ? 'נועל…' : 'נעל והורד'}</PrimaryButton>
    </ToolSide>
  )
}
