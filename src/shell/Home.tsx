import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useUIStore, usePick } from '../store'
import { useLibrary, favouriteTools } from '../store/library'
import { useIsMobile } from '../hooks/useIsMobile'
import type { SessionMeta } from '../utils/sessions'
import { TOOLS, toolById, type ToolId } from '../tools/catalog'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/controls'
import { Art } from '../ui/Art'
import { touch, glide } from '../ui/motion'
import { isNative } from '../native/host'
import { DocList, Star, Thumb, asFile, pagesText, timeAgo, useDocActions } from './Docs'
import { Shelf, ToolRow } from './Shelf'
import { Frame, fileItem, pickFile } from './Shell'

export const About = () =>
  <p className="m" style={{ textAlign: 'center', marginTop: 28 }}>{isNative ? `פועל מקומית במכשיר · גרסה ${__APP_VERSION__}` : 'הקבצים נשארים במכשיר שלך'}</p>

export const HomePage: React.FC<{ path: string; starred: boolean }> = ({ path, starred }) =>
  useIsMobile() ? <PhoneHome path={path} /> : <DeskHome path={path} starred={starred} />

const PhoneHome: React.FC<{ path: string }> = ({ path }) => {
  const navigate = useNavigate()
  const documents = useLibrary(s => s.documents)
  // Decided on the way in, so a block never moves under the finger
  const [mine] = useState(() => favouriteTools(useLibrary.getState().uses))
  return (
    <Frame path={path}>
      <h1>מה פותחים היום?</h1>
      <button type="button" className="drop" style={{ marginTop: 16, '--i': 1 } as React.CSSProperties} onClick={pickFile}>
        <Art name="open" /><b>פתיחת PDF</b><span className="m">לקריאה, לעריכה או לחתימה</span>
      </button>
      <div style={{ '--i': 2, marginTop: 14 } as React.CSSProperties}>
        <Shelf title="הכלים שלך" tone="mint" tools={mine.map(id => toolById(id)!)} play>
          <button type="button" className="shelf-all" onClick={() => navigate('/tools')}>כל הכלים<Icon name="next" size={20} /></button>
        </Shelf>
      </div>
      <h2 className="sec" style={{ '--i': 5 } as React.CSSProperties}>אחרונים</h2>
      <DocList docs={documents.slice(0, 12)} empty={<><b>עוד אין כאן מסמכים</b><span>כל קובץ שנפתח יופיע כאן, עם כל מה שנעשה בו.</span></>} />
      <About />
    </Frame>
  )
}

const FRONT: ToolId[] = ['merge', 'unlock', 'organize', 'sign', 'compress', 'to-word']

const DeskHome: React.FC<{ path: string; starred: boolean }> = ({ path, starred }) => {
  const navigate = useNavigate()
  const { documents, starred: stars, query, loaded } = useLibrary()
  const act = useDocActions()
  const { addToast, setMergeItems, setMergePageOrder } = usePick(useUIStore, 'addToast', 'setMergeItems', 'setMergePageOrder')
  const [cards, setCards] = useState(() => localStorage.getItem('docsView') !== 'list')
  const [chosen, setChosen] = useState<string[]>([])
  const view = (v: boolean) => { setCards(v); localStorage.setItem('docsView', v ? 'cards' : 'list') }

  const q = query.trim().toLowerCase()
  const docs = documents.filter(d => (!starred || stars.includes(d.id)) && d.name.toLowerCase().includes(q))
  const tools = q ? TOOLS.filter(t => `${t.label} ${t.desc}`.toLowerCase().includes(q)) : []
  const picked = docs.filter(d => chosen.includes(d.id))
  const pick = (id: string) => setChosen(c => c.includes(id) ? c.filter(x => x !== id) : [...c, id])
  const one = picked.length === 1

  const merge = async () => {
    try {
      const files = await Promise.all(chosen.filter(id => picked.some(d => d.id === id)).map(asFile))
      setMergePageOrder([])
      setMergeItems(files.map(fileItem))
      navigate('/tools/merge')
    } catch (e) { console.error(e); addToast('אחד הקבצים לא נטען', 'error') }
  }

  return (
    <>
      <Frame path={path}>
        <div className="row">
          <h1 className="grow">{starred ? 'מועדפים' : q ? 'תוצאות החיפוש' : 'המסמכים שלי'}</h1>
          <IconButton icon="grid" label="תצוגת כרטיסים" on={cards} onClick={() => view(true)} />
          <IconButton icon="list" label="תצוגת רשימה" on={!cards} onClick={() => view(false)} />
        </div>
        {!starred && !q && (
          <div style={{ marginTop: 18 }}><Shelf tone="mint" tools={FRONT.map(id => toolById(id)!)} play /></div>
        )}
        {tools.length > 0 && <div className="tl" style={{ marginTop: 20 }}>{tools.map(t => <ToolRow key={t.id} tool={t} />)}</div>}
        {!starred && !q ? <h2>אחרונים</h2> : <div style={{ height: 18 }} />}
        {docs.length > 0 ? (
          <div className={`docs rise ${cards ? '' : 'list'}`}>
            {docs.map((d, i) => <DocCard key={d.id} d={d} i={i} chosen={chosen.includes(d.id)} onPick={() => pick(d.id)} onOpen={e => act.open(d, e)} />)}
          </div>
        ) : loaded && !tools.length && (
          <div className="empty">
            {!q && <Art name={starred ? 'star' : 'open'} play />}
            <b>{q ? 'אין מסמך או כלי בשם הזה' : starred ? 'עוד אין מועדפים' : 'עוד אין כאן מסמכים'}</b>
            <span>{q ? '' : starred ? 'הכוכב שליד שם המסמך מוסיף אותו לכאן.' : 'גוררים לכאן קובץ, או לוחצים על פתיחת קובץ.'}</span>
          </div>
        )}
        <About />
      </Frame>
      <AnimatePresence>
        {picked.length > 0 && (
          <m.div className="selbar" role="toolbar" aria-label="פעולות על הנבחרים"
            initial={{ y: 90, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 90, opacity: 0, transition: { duration: 0.18 } }} transition={glide}>
            <button type="button" className="pill mint" disabled={picked.length < 2} onClick={merge}><Icon name="merge" />מיזוג</button>
            {one && <button type="button" className="pill" onClick={() => act.share(picked[0])}><Icon name="share" />שיתוף</button>}
            {one && <button type="button" className="pill" onClick={() => act.print(picked[0])}><Icon name="print" />הדפסה</button>}
            <button type="button" className="pill" onClick={async () => { if (await act.remove(picked)) setChosen([]) }}><Icon name="trash" />מחיקה</button>
            <span className="grow" />
            <m.b key={picked.length} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={touch}>{one ? 'מסמך אחד נבחר' : `${picked.length} מסמכים נבחרו`}</m.b>
            <IconButton icon="x" label="ביטול הבחירה" onClick={() => setChosen([])} />
          </m.div>
        )}
      </AnimatePresence>
    </>
  )
}

const DocCard: React.FC<{ d: SessionMeta; i: number; chosen: boolean; onPick: () => void; onOpen: (e: React.MouseEvent) => void }> = ({ d, i, chosen, onPick, onOpen }) => (
  <article className={`card d ${chosen ? 'sel' : ''}`} data-doc={d.id} style={{ '--i': i } as React.CSSProperties}>
    <button type="button" className="open" aria-label={`פתיחת ${d.name}`} onClick={onOpen} />
    <div className="pv"><Thumb d={d} /></div>
    <div className="meta">
      <div className="grow"><b className="el">{d.name}</b><span className="m">{pagesText(d.pageCount)} · {timeAgo(d.updatedAt)}</span></div>
      <Star id={d.id} />
    </div>
    <button type="button" className="ck" aria-label={`בחירת ${d.name}`} aria-pressed={chosen} onClick={onPick}><Icon name="check" size={18} /></button>
  </article>
)
