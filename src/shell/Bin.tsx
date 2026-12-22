import React from 'react'
import { useUIStore, usePick } from '../store'
import { useLibrary } from '../store/library'
import { daysLeft, type SessionMeta } from '../utils/sessions'
import { Icon } from '../ui/Icon'
import { Art } from '../ui/Art'
import { IconButton } from '../ui/controls'
import { Thumb } from './Docs'

/** The recycle bin: every deleted document, until its time is up. */
export const Bin: React.FC = () => {
  const { bin, loaded, restore, destroy } = useLibrary()
  const { confirm, addToast } = usePick(useUIStore, 'confirm', 'addToast')

  const back = async (d: SessionMeta) => {
    try {
      const name = await restore(d.id)
      if (name) addToast(name === d.name ? 'המסמך חזר לרשימה' : `המסמך חזר לרשימה בשם "${name}"`, 'success')
    } catch (e) { console.error(e); addToast('השחזור לא הצליח', 'error') }
  }
  const forGood = async (docs: SessionMeta[]) => {
    const ok = await confirm({
      title: docs.length === 1 ? 'מחיקה לצמיתות' : 'ריקון סל המחזור',
      message: docs.length === 1 ? `"${docs[0].name}" יימחק לצמיתות. אי אפשר לשחזר אותו אחר כך.`
        : `${docs.length} מסמכים יימחקו לצמיתות. אי אפשר לשחזר אותם אחר כך.`,
      confirmLabel: 'מחק לצמיתות', danger: true,
    })
    if (ok) await destroy(docs.map(d => d.id))
  }

  if (!bin.length) return loaded ? (
    <div className="empty"><Art name="trash" play /><b>סל המחזור ריק</b><span>מסמך שנמחק מחכה כאן 30 יום, ואפשר להחזיר אותו.</span></div>
  ) : null
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div className="row">
        <span className="m grow">כל מסמך נמחק לצמיתות 30 יום אחרי שהגיע לכאן.</span>
        <button type="button" className="pill" onClick={() => forGood(bin)}>ריקון הסל</button>
      </div>
      {bin.map(d => {
        const left = daysLeft(d)
        return (
          <div key={d.id} className="f">
            <span className="th"><Thumb d={d} /></span>
            <span className="grow"><b className="el">{d.name}</b><span className="m">{left === 1 ? 'נשאר יום אחד' : left === 2 ? 'נשארו יומיים' : `נשארו ${left} ימים`}</span></span>
            <button type="button" className="pill" aria-label={`שחזור ${d.name}`} onClick={() => back(d)}><Icon name="undo" />שחזור</button>
            <IconButton icon="trash" label={`מחיקה לצמיתות של ${d.name}`} onClick={() => forGood([d])} />
          </div>
        )
      })}
    </div>
  )
}
