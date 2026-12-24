import React, { useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { triggerDownload } from '../../../utils/pdfExport'
import { useEditedBytes } from '../../../hooks/usePageOps'
import { askFileName } from '../../ui/PromptDialog'
import { EmptyHint, InfoBar, PrimaryButton, ToolSide, loadEditedForText } from '../toolsShared'

export const ToExcelPanel: React.FC = () => {
  const { pdfDoc, fileName } = usePick(usePDFStore, 'pdfDoc', 'fileName')
  const { addToast } = usePick(useUIStore, 'addToast')
  const [busy, setBusy] = useState(false), [at, setAt] = useState(0)
  const getEdited = useEditedBytes()

  if (!pdfDoc) return <EmptyHint />

  const convert = async () => {
    const outName = await askFileName(`${fileName.replace(/\.pdf$/i, '')}.xlsx`, '.xlsx')
    if (!outName) return
    setBusy(true)
    try {
      // Read the edited doc so page order matches what the user sees
      const edited = await loadEditedForText(getEdited)
      setAt(0)
      const made = await (await import('../../../layout/excel')).excelOf(edited, n => setAt(n + 1)).finally(() => edited.destroy())
      if (!made) {
        addToast('לא נמצא טקסט במסמך. אם הדפים הם תמונות, הכלי "זיהוי טקסט" קורא אותם קודם', 'warning')
        return
      }
      await triggerDownload(
        new Blob([made.bytes.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        outName
      )
      const { sheets, pictures } = made
      addToast(`קובץ Excel ירד${sheets > 1 ? ` עם ${sheets} גיליונות` : ''}${pictures ? `. ${pictures > 1 ? `${pictures} עמודים הם תמונות` : 'עמוד אחד הוא תמונה'} ולא ${pictures > 1 ? 'נכללו' : 'נכלל'} בו` : ''}`, pictures ? 'warning' : 'success')
    } catch (e) { console.error(e); addToast('שגיאה בהמרה לאקסל', 'error') } finally { setBusy(false) }
  }

  return (
    <ToolSide>
      <InfoBar text="טבלאות יוצאות עם העמודות, הצבעים והתאים הממוזגים שלהן, ומספרים ותאריכים נכנסים כערכים שאפשר לחשב. כל עמוד הוא גיליון, וטבלה שנמשכת על כמה עמודים נשארת אחת. תמונות לא עוברות." />
      <PrimaryButton onClick={convert} busy={busy} disabled={busy}>
        {busy ? at && pdfDoc.numPages > 1 ? `ממיר עמוד ${at} מתוך ${pdfDoc.numPages}…` : 'ממיר…' : 'המר ל-Excel והורד'}
      </PrimaryButton>
    </ToolSide>
  )
}
