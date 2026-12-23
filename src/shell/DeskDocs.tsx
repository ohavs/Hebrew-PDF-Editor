import React, { useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useNavigate } from 'react-router-dom'
import { useUIStore, usePick } from '../store'
import { useLibrary } from '../store/library'
import type { SessionMeta } from '../utils/sessions'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/controls'
import { glide, touch } from '../ui/motion'
import { DocNote, Read, Thumb, asFile, useDocActions } from './Docs'
import { dragDocs, fileAway } from './Filing'
import { fileItem } from './Shell'

/** Cards or rows on a PC, the same choice for every list. */
export function useCards() {
  const [cards, setCards] = useState(() => localStorage.getItem('docsView') !== 'list')
  const view = (v: boolean) => { setCards(v); localStorage.setItem('docsView', v ? 'cards' : 'list') }
  const switcher = <>
    <IconButton icon="grid" label="תצוגת כרטיסים" on={cards} onClick={() => view(true)} />
    <IconButton icon="list" label="תצוגת רשימה" on={!cards} onClick={() => view(false)} />
  </>
  return { cards, switcher }
}

/** What is chosen in a list, in the order it was. */
export function useChoice() {
  const [chosen, setChosen] = useState<string[]>([])
  return {
    chosen,
    pick: (id: string) => setChosen(c => c.includes(id) ? c.filter(x => x !== id) : [...c, id]),
    clear: () => setChosen([]),
  }
}
type Choice = ReturnType<typeof useChoice>

/** Documents on a PC. A press on one that is chosen drags all that are. `first` stands before them, and `lead` makes
    the last one that was read stand out. */
export const DocGrid: React.FC<{ docs: SessionMeta[]; cards: boolean; choice: Choice; empty?: React.ReactNode; first?: React.ReactNode; lead?: boolean }> = ({ docs, cards, choice, empty, first, lead }) => {
  const act = useDocActions()
  const loaded = useLibrary(s => s.loaded)
  if (!docs.length) return loaded && empty ? <div className="empty">{empty}</div> : null
  return (
    <div className={`docs rise ${cards ? '' : 'list'}`}>
      {first}
      {docs.map((d, i) => {
        const chosen = choice.chosen.includes(d.id), on = lead && cards && !i
        return (
          <article key={d.id} className={`card d ${chosen ? 'sel' : ''} ${on ? 'going' : ''}`} data-doc={d.id} style={{ '--i': i } as React.CSSProperties}
            draggable onDragStart={dragDocs(chosen ? docs.filter(x => choice.chosen.includes(x.id)).map(x => x.id) : [d.id])}>
            <button type="button" className="open" aria-label={`פתיחת ${d.name}`} onClick={e => act.open(d, e)} />
            <div className="pv"><Thumb d={d} />{!on && <Read d={d} />}</div>
            <div className="meta">
              <div className="grow">{on && <small>ממשיכים לקרוא</small>}<b className="el">{d.name}</b><span className="m el"><DocNote d={d} /></span>{on && <Read d={d} />}</div>
            </div>
            <button type="button" className="ck" aria-label={`בחירת ${d.name}`} aria-pressed={chosen} onClick={() => choice.pick(d.id)}><Icon name="check" size={18} /></button>
          </article>
        )
      })}
    </div>
  )
}

export const DocBar: React.FC<{ docs: SessionMeta[]; choice: Choice }> = ({ docs, choice }) => {
  const navigate = useNavigate()
  const act = useDocActions()
  const { addToast, setMergeItems, setMergePageOrder, setBatch } = usePick(useUIStore, 'addToast', 'setMergeItems', 'setMergePageOrder', 'setBatch')
  const picked = choice.chosen.flatMap(id => docs.find(d => d.id === id) ?? [])
  const one = picked.length === 1
  const together = async (to: 'merge' | 'batch') => {
    try {
      // One after the other: some may ask for their passwords
      const files: File[] = []
      for (const d of picked) { const file = await asFile(d.id, to === 'batch'); if (!file) return; files.push(file) }
      if (to === 'batch') setBatch({ files })
      else { setMergePageOrder([]); setMergeItems(files.map(fileItem)) }
      navigate(`/tools/${to}`)
    } catch (e) { console.error(e); addToast('אחד הקבצים לא נטען', 'error') }
  }
  return (
    <AnimatePresence>
      {picked.length > 0 && (
        <m.div className="selbar" role="toolbar" aria-label="פעולות על הנבחרים"
          initial={{ y: 90, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 90, opacity: 0, transition: { duration: 0.18 } }} transition={glide}>
          {!one && <button type="button" className="pill mint" onClick={() => together('merge')}><Icon name="merge" />מיזוג</button>}
          {!one && <button type="button" className="pill" onClick={() => together('batch')}><Icon name="tools" />פעולה על כולם</button>}
          {one && <button type="button" className="pill" onClick={() => act.share(picked[0])}><Icon name="share" />שיתוף</button>}
          {one && <button type="button" className="pill" onClick={() => act.print(picked[0])}><Icon name="print" />הדפסה</button>}
          {one && <button type="button" className="pill" onClick={() => act.rename(picked[0]).then(choice.clear)}><Icon name="pen" />שינוי שם</button>}
          <button type="button" className="pill" onClick={() => fileAway(picked)}><Icon name="folder" />תיקייה ותגיות</button>
          <button type="button" className="pill" onClick={async () => { if (await act.remove(picked)) choice.clear() }}><Icon name="trash" />מחיקה</button>
          <span className="grow" />
          <m.b key={picked.length} style={{ whiteSpace: 'nowrap' }} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={touch}>{one ? 'נבחר אחד' : `נבחרו ${picked.length}`}</m.b>
          <IconButton icon="x" label="ביטול הבחירה" onClick={choice.clear} />
        </m.div>
      )}
    </AnimatePresence>
  )
}
