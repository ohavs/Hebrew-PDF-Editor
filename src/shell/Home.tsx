import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLibrary, favouriteTools } from '../store/library'
import { useIsMobile } from '../hooks/useIsMobile'
import { matches } from '../utils/match'
import { TOOLS, toolById, type ToolId } from '../tools/catalog'
import { Icon } from '../ui/Icon'
import { Art } from '../ui/Art'
import { isNative } from '../native/host'
import { DocBar, DocGrid, useCards, useChoice } from './DeskDocs'
import { DocList } from './Docs'
import { Shelf, ToolRow } from './Shelf'
import { Frame, pickFile } from './Shell'

export const About = () =>
  <p className="m" style={{ textAlign: 'center', marginTop: 28 }}>{isNative ? `פועל מקומית במכשיר · גרסה ${__APP_VERSION__}` : 'הקבצים נשארים במכשיר שלך'}</p>

export const HomePage: React.FC<{ path: string }> = ({ path }) => useIsMobile() ? <PhoneHome path={path} /> : <DeskHome path={path} />

/** The way in. Large while there is nothing else to open. */
const Open: React.FC<{ size: 'big' | 'low' | 'cell'; note?: string }> = ({ size, note }) => (
  <button type="button" className={`drop ${size}`} onClick={pickFile}>
    <Art name="open" /><span><b>פתיחת PDF</b>{note && <span className="m">{note}</span>}</span>
  </button>
)

/** Paper is brought in from here as well. */
const Scan: React.FC<{ size: 'low' | 'cell' }> = ({ size }) => {
  const navigate = useNavigate()
  return (
    <button type="button" className={`drop ${size}`} onClick={() => navigate('/tools/scan')}>
      <Art name="scan" /><span><b>סריקה</b>{size === 'low' && <span className="m">צילום של דפים לקובץ PDF</span>}</span>
    </button>
  )
}

const PhoneHome: React.FC<{ path: string }> = ({ path }) => {
  const navigate = useNavigate()
  const { documents, loaded } = useLibrary()
  // Decided on the way in, so a block never moves under the finger
  const [mine] = useState(() => { const { scan: _, ...uses } = useLibrary.getState().uses; return favouriteTools(uses) })
  const any = documents.length > 0
  return (
    <Frame path={path}>
      <h1>מה פותחים היום?</h1>
      <div style={{ '--i': 1, marginTop: 16 } as React.CSSProperties}>
        {any || !loaded ? <div className="ways"><Open size="cell" /><Scan size="cell" /></div>
          : <div className="stack"><Open size="big" note="לקריאה, לעריכה או לחתימה" /><Scan size="low" /></div>}
      </div>
      <div style={{ '--i': 2, marginTop: 10 } as React.CSSProperties}>
        <DocList docs={documents.slice(0, 4)} lead />
        {documents.length > 4 && <button type="button" className="all-docs" onClick={() => navigate('/files')}>כל מה שנפתח כאן<Icon name="next" size={20} /></button>}
      </div>
      <div style={{ '--i': 3, marginTop: 18 } as React.CSSProperties}>
        <Shelf title="הכלים שלך" tone="mint" tools={mine.map(id => toolById(id)!)} play>
          <button type="button" className="shelf-all" onClick={() => navigate('/tools')}>כל הכלים<Icon name="next" size={20} /></button>
        </Shelf>
      </div>
      <About />
    </Frame>
  )
}

const FRONT: ToolId[] = ['merge', 'unlock', 'organize', 'sign', 'compress', 'to-word']
/** Two rows of them in a common window, so that the tools are not far. */
const FEW = 6

const DeskHome: React.FC<{ path: string }> = ({ path }) => {
  const { documents, query, loaded } = useLibrary()
  const { cards, switcher } = useCards(), choice = useChoice()
  const [all, setAll] = useState(false)

  const q = query.trim()
  const docs = q ? documents.filter(d => matches(d.name, q)) : documents
  const shown = q || all || docs.length <= FEW + 1 ? docs : docs.slice(0, FEW)
  const tools = q ? TOOLS.filter(t => matches(`${t.label} ${t.desc}`, q)) : []

  return (
    <>
      <Frame path={path}>
        <div className="row">
          <h1 className="grow">{q ? 'תוצאות החיפוש' : 'מה פותחים היום?'}</h1>
          {documents.length > 0 && switcher}
        </div>
        {tools.length > 0 && <div className="tl" style={{ marginTop: 20 }}>{tools.map(t => <ToolRow key={t.id} tool={t} />)}</div>}
        <div style={{ height: 18 }} />
        {!q && loaded && !documents.length ? <Open size="big" note="גוררים לכאן קובץ, או לוחצים כדי לבחור" />
          : <DocGrid docs={shown} cards={cards} choice={choice} lead={!q}
            first={!q && <Open size={cards ? 'cell' : 'low'} note="או גוררים קובץ לכאן" />}
            empty={q && !tools.length && <b>אין מסמך או כלי בשם הזה</b>} />}
        {shown.length < docs.length && <button type="button" className="all-docs" onClick={() => setAll(true)}>עוד {docs.length - shown.length} שנפתחו כאן<Icon name="down2" size={20} /></button>}
        {!q && <div style={{ marginTop: 22 }}><Shelf title="כלים" tone="mint" tools={FRONT.map(id => toolById(id)!)} play /></div>}
        <About />
      </Frame>
      <DocBar docs={docs} choice={choice} />
    </>
  )
}
