import React, { useEffect } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useAnnotationsStore, usePDFStore } from '../store'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/controls'
import { glide } from '../ui/motion'
import { findFields, leaveForm, step, useForm } from './state'

const many = (n: number) => n === 1 ? 'שדה אחד' : `${n} שדות`

/** Offers to find the form's fields, and says what came of it. */
export const FormBar: React.FC = () => {
  const { state, count, page, field } = useForm()
  const pages = usePDFStore(s => s.pageCount)
  const loading = usePDFStore(s => s.isLoading)
  // It has said what it had to once something is being written
  useEffect(() => { if (state === 'ready' && field) useForm.setState({ state: 'on' }) }, [state, field])
  const open = !loading && (state === 'asking' || state === 'reading' || state === 'ready')
  return (
    <AnimatePresence>
      {open && (
        <m.div key="form" data-ui className="formbar no-print" role="region" aria-label="טופס" initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }} transition={glide}>
          <Icon name="form" size={26} />
          <div className="grow" aria-live="polite">
            {state === 'asking' ? <><b>במסמך הזה יש טופס</b><span className="m">לזהות {count === 1 ? 'את השדה שבו' : `את ${count} השדות שבו`}, כדי לכתוב בהם ישירות?</span></>
              : state === 'reading' ? <><b>מזהה את השדות…</b><span className="m">{pages > 1 ? `דף ${page} מתוך ${pages}` : ''}</span></>
              : <><b>{count === 1 ? 'השדה מוכן' : `${many(count)} מוכנים`}</b><span className="m">לוחצים על שדה וכותבים</span></>}
          </div>
          <div className="row">
            {state === 'asking' ? <>
              <button type="button" className="pill dark-pill" onClick={() => findFields()}>זיהוי השדות</button>
              <button type="button" className="pill" onClick={leaveForm}>לא, תודה</button>
            </> : state === 'reading' ? <button type="button" className="pill" onClick={leaveForm}>ביטול</button> : <>
              <button type="button" className="pill" onClick={leaveForm}>ביטול הזיהוי</button>
              <IconButton icon="x" label="סגירה" size={20} onClick={() => useForm.setState({ state: 'on' })} />
            </>}
          </div>
        </m.div>
      )}
    </AnimatePresence>
  )
}

/** Over the keyboard: which field this is, and on to the next. */
export const FieldRow: React.FC = () => {
  const id = useForm(s => s.field)
  const f = useAnnotationsStore(s => s.formFields.find(f => f.id === id))
  if (!f) return null
  return (
    <>
      <span className="el grow">{f.label || f.name}</span>
      <IconButton icon="back" label="השדה הקודם" onClick={() => step(f.id, -1)} />
      <IconButton icon="next" label="השדה הבא" onClick={() => step(f.id, 1)} />
      <IconButton icon="check" label="סיום" onClick={() => (document.activeElement as HTMLElement)?.blur()} />
    </>
  )
}
