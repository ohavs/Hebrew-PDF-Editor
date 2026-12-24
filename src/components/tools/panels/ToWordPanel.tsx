import React, { useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { triggerDownload } from '../../../utils/pdfExport'
import { useEditedBytes } from '../../../hooks/usePageOps'
import { askFileName } from '../../ui/PromptDialog'
import { EmptyHint, InfoBar, PrimaryButton, ToolSide, loadEditedForText } from '../toolsShared'

export const ToWordPanel: React.FC = () => {
  const { pdfDoc, fileName } = usePick(usePDFStore, 'pdfDoc', 'fileName')
  const { addToast } = usePick(useUIStore, 'addToast')
  const [busy, setBusy] = useState(false), [at, setAt] = useState(0)
  const getEdited = useEditedBytes()

  if (!pdfDoc) return <EmptyHint />

  const convert = async () => {
    const outName = await askFileName(`${fileName.replace(/\.pdf$/i, '')}.docx`, '.docx')
    if (!outName) return
    setBusy(true)
    try {
      // Extract from the edited doc so page order matches what the user sees
      const edited = await loadEditedForText(getEdited)
      setAt(0)
      const docx = await (await import('../../../layout/word')).wordOf(edited, n => setAt(n + 1)).finally(() => edited.destroy())
      if (!docx) {
        addToast('לא נמצא טקסט במסמך. אם הדפים הם תמונות, הכלי "זיהוי טקסט" קורא אותם קודם', 'warning')
        return
      }
      await triggerDownload(
        new Blob([docx.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
        outName
      )
      addToast('קובץ Word ירד בהצלחה', 'success')
    } catch (e) { console.error(e); addToast('שגיאה בהמרה לוורד', 'error') } finally { setBusy(false) }
  }

  return (
    <ToolSide>
      <InfoBar text="יוצא קובץ Word לעריכה, קרוב ככל האפשר למקור: גופנים, כותרות, רשימות, טבלאות, טורים ותמונות. מסמך סרוק עובר קודם דרך הכלי &quot;זיהוי טקסט&quot;." />
      <PrimaryButton onClick={convert} busy={busy} disabled={busy}>
        {busy ? at && pdfDoc.numPages > 1 ? `ממיר עמוד ${at} מתוך ${pdfDoc.numPages}…` : 'ממיר…' : 'המר ל-Word והורד'}
      </PrimaryButton>
    </ToolSide>
  )
}
