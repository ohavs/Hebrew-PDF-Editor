import React, { useEffect, useState } from 'react'
import { usePDFStore } from '../../store'
import { namesOf, type PageName } from '../../read/places'

const NONE: PageName[] = []
/** What the file calls its pages, by their place in it. */
export function usePageNames(): PageName[] {
  const pdfDoc = usePDFStore(s => s.pdfDoc)
  const [names, setNames] = useState<{ of: unknown; all: PageName[] }>({ of: null, all: NONE })
  useEffect(() => {
    let live = true
    if (pdfDoc) namesOf(pdfDoc).then(all => { if (live) setNames({ of: pdfDoc, all }) })
    return () => { live = false }
  }, [pdfDoc])
  return names.of === pdfDoc ? names.all : NONE
}

/** Under the picture of a page: which one it is, and what the file calls it. */
export const PageCaption: React.FC<{ n: number; name?: PageName }> = ({ n, name }) => (
  <div className="page-caption">
    <span>{n}</span>
    {name?.label && <b dir="auto">{name.label}</b>}
    {name?.title && <small dir="auto" title={name.title}>{name.title}</small>}
  </div>
)
