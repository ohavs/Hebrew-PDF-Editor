import React, { useEffect, useState } from 'react'
import { usePDFStore, usePick } from '../../../store'
import { pagesWithoutText, readDocument, useReading } from '../../../ocr/document'
import { ReadPages } from '../../../ocr/ReadPages'
import { EmptyHint, InfoBar, PrimaryButton, Spinner, ToolSide } from '../toolsShared'

/** Pages that are pictures get the words that are in the pictures. */
export const ReadTextPanel: React.FC = () => {
  const { pdfDoc, pageCount, texts } = usePick(usePDFStore, 'pdfDoc', 'pageCount', 'texts')
  const reading = useReading(s => !!s.doc)
  const [pages, setPages] = useState<number[] | null>(null)
  useEffect(() => {
    if (!pdfDoc || reading) return
    let live = true
    setPages(null)
    pagesWithoutText(() => live).then(p => { if (live) setPages(p) })
    return () => { live = false }
  }, [pdfDoc, texts, reading])

  if (!pdfDoc) return <EmptyHint />
  const n = pages?.length ?? 0
  return (
    <ToolSide>
      {reading ? <ReadPages /> : !pages ? <div className="row"><Spinner /><span className="m">בודק אילו דפים הם תמונות…</span></div>
        : !n ? <InfoBar text="אין כאן עוד דפים לזיהוי. בדפים שיש בהם טקסט אפשר לחפש, לסמן ולהעתיק." /> : <>
          <InfoBar text={`${pageCount === 1 ? 'הדף הוא תמונה' : n === pageCount ? 'כל הדפים הם תמונות' : n === 1 ? 'אחד הדפים הוא תמונה' : `${n} מתוך ${pageCount} דפים הם תמונות`}, ולכן אי אפשר לחפש או להעתיק. אחרי הזיהוי אפשר, והדף נראה בדיוק אותו דבר. טקסט מודפס בלבד, לא כתב יד.`} />
          <PrimaryButton onClick={() => readDocument(pages)}>{n === 1 ? 'זיהוי הטקסט' : `זיהוי הטקסט ב-${n} דפים`}</PrimaryButton>
        </>}
    </ToolSide>
  )
}
