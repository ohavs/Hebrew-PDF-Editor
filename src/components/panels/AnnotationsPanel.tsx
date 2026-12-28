import React from 'react'
import { format } from 'date-fns'
import { useAnnotationsStore, usePDFStore, usePick } from '../../store'
import type { Annotation } from '../../store/types'
import { isLoose } from '../../edit/geometry'
import { openObject } from '../../edit/gestures'
import { Icon, type IconName } from '../../ui/Icon'
import { IconButton } from '../../ui/controls'

const KIND: Record<Annotation['type'], [string, IconName]> = {
  highlight: ['הדגשה', 'mark'], underline: ['קו מתחת', 'under'], strikethrough: ['קו חוצה', 'strike'], draw: ['ציור', 'pen'], shape: ['צורה', 'shapes'],
  textbox: ['טקסט', 'text'], sticky: ['הערה', 'note'], stamp: ['חותמת', 'stamp'], signature: ['חתימה', 'sign'], image: ['תמונה', 'image'],
}
const says = (a: Annotation) => a.type === 'textbox' || a.type === 'sticky' ? a.content : a.type === 'stamp' ? a.text : ''

/** Everything that was put on the document, page by page. */
export const AnnotationsPanel: React.FC = () => {
  const { annotations, removeAnnotation, select, selectedIds, deleteAllOnPage } = usePick(useAnnotationsStore, 'annotations', 'removeAnnotation', 'select', 'selectedIds', 'deleteAllOnPage')
  const { pageOrder, currentPage, setCurrentPage } = usePick(usePDFStore, 'pageOrder', 'currentPage', 'setCurrentPage')
  // The text of a page that was made here is the page itself
  const all = annotations.filter(a => isLoose(a) && !a.flow)
  if (!all.length) return <p className="m" style={{ padding: 18, textAlign: 'center' }}>מה שתוסיף למסמך יופיע כאן: טקסט, סימונים, הערות וחתימות.</p>
  return (
    <div className="marks">
      {pageOrder.map((page, at) => {
        const here = all.filter(a => a.pageIndex === page)
        return here.length > 0 && (
          <section key={page} aria-label={`דף ${at + 1}`}>
            <h3><span className="grow">דף {at + 1}</span>{page === currentPage && here.length > 1 && <button type="button" onClick={() => deleteAllOnPage(page)}>ניקוי הדף</button>}</h3>
            {here.map(a => {
              const [name, icon] = KIND[a.type]
              return (
                <div key={a.id} className="mk" aria-current={selectedIds.includes(a.id) || undefined}>
                  <button type="button" className="open" onClick={() => { setCurrentPage(page); if (a.type === 'sticky') openObject(a.id); else select([a.id]) }}>
                    <Icon name={icon} size={20} />
                    <span className="grow"><b className="el">{says(a).trim() || name}</b><small className="el">{[says(a).trim() && name, format(a.createdAt, 'dd/MM HH:mm'), a.author].filter(Boolean).join(' · ')}</small></span>
                  </button>
                  <IconButton icon="trash" label={`מחיקה: ${name}`} size={17} onClick={() => removeAnnotation(a.id)} />
                </div>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
