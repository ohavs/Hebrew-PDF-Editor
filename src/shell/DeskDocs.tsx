import React from 'react'
import { useNavigate } from 'react-router-dom'
import { useUIStore, usePick } from '../store'
import { useLibrary } from '../store/library'
import type { SessionMeta } from '../utils/sessions'
import { Icon } from '../ui/Icon'
import { DocNote, Star, Thumb, asFile, useDocActions } from './Docs'
import { dragDocs, fileAway } from './Filing'
import { Card, SelBar, type Choice } from './Grid'
import { fileItem } from './Shell'

/** Documents on a PC. A press on one that is chosen drags all that are. */
export const DocGrid: React.FC<{ docs: SessionMeta[]; cards: boolean; choice: Choice; empty: React.ReactNode }> = ({ docs, cards, choice, empty }) => {
  const act = useDocActions()
  const loaded = useLibrary(s => s.loaded)
  if (!docs.length) return loaded && empty ? <div className="empty">{empty}</div> : null
  return (
    <div className={`docs rise ${cards ? '' : 'list'}`}>
      {docs.map((d, i) => {
        const chosen = choice.chosen.includes(d.id)
        return (
          <Card key={d.id} id={d.id} name={d.name} i={i} note={<DocNote d={d} />} picture={<Thumb d={d} />}
            chosen={chosen} onPick={() => choice.pick(d.id)} onOpen={e => act.open(d, e)} onDrag={dragDocs(chosen ? docs.filter(x => choice.chosen.includes(x.id)).map(x => x.id) : [d.id])}>
            <Star id={d.id} />
          </Card>
        )
      })}
    </div>
  )
}

export const DocBar: React.FC<{ docs: SessionMeta[]; choice: Choice }> = ({ docs, choice }) => {
  const navigate = useNavigate()
  const act = useDocActions()
  const { addToast, setMergeItems, setMergePageOrder } = usePick(useUIStore, 'addToast', 'setMergeItems', 'setMergePageOrder')
  const picked = choice.chosen.flatMap(id => docs.find(d => d.id === id) ?? [])
  const one = picked.length === 1
  const merge = async () => {
    try {
      const files = await Promise.all(picked.map(d => asFile(d.id)))
      setMergePageOrder([])
      setMergeItems(files.map(fileItem))
      navigate('/tools/merge')
    } catch (e) { console.error(e); addToast('אחד הקבצים לא נטען', 'error') }
  }
  return (
    <SelBar count={picked.length} words={['מסמך אחד נבחר', 'מסמכים נבחרו']} onClear={choice.clear}>
      <button type="button" className="pill mint" disabled={picked.length < 2} onClick={merge}><Icon name="merge" />מיזוג</button>
      {one && <button type="button" className="pill" onClick={() => act.share(picked[0])}><Icon name="share" />שיתוף</button>}
      {one && <button type="button" className="pill" onClick={() => act.print(picked[0])}><Icon name="print" />הדפסה</button>}
      <button type="button" className="pill" onClick={() => fileAway(picked)}><Icon name="folder" />תיקייה ותגיות</button>
      <button type="button" className="pill" onClick={async () => { if (await act.remove(picked)) choice.clear() }}><Icon name="trash" />מחיקה</button>
    </SelBar>
  )
}
