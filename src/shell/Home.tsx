import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { filedAs, useFiling } from '../store/filing'
import { useLibrary, favouriteTools } from '../store/library'
import { useIsMobile } from '../hooks/useIsMobile'
import { matches } from '../utils/match'
import { TOOLS, toolById, type ToolId } from '../tools/catalog'
import { Icon } from '../ui/Icon'
import { Art } from '../ui/Art'
import { isNative } from '../native/host'
import { DeviceHits, DEVICE } from './Device'
import { DocBar, DocGrid } from './DeskDocs'
import { DocList } from './Docs'
import { Folders, Marks, useTags } from './Filing'
import { useCards, useChoice } from './Grid'
import { Shelf, ToolRow } from './Shelf'
import { Frame, pickFile } from './Shell'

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
      {isNative && (
        <button type="button" className="tool-go line" style={{ '--i': 1, marginTop: 8 } as React.CSSProperties} onClick={() => navigate('/device')}>
          <Art name={DEVICE.icon} size={58} /><span className="grow"><b>{DEVICE.title}</b><span className="m">כל קובצי ה-PDF ברשימה אחת</span></span><Icon name="next" size={20} />
        </button>
      )}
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
  const { documents, starred: stars, query, loaded } = useLibrary()
  const filing = useFiling()
  const { cards, switcher } = useCards(), choice = useChoice()

  const q = query.trim()
  const mine = documents.filter(d => !starred || stars.includes(d.id))
  const { tag, setTag, options, tagged } = useTags(mine)
  const docs = q ? mine.filter(d => matches(`${d.name} ${filedAs(d.id, filing)}`, q)) : tagged
  const tools = q ? TOOLS.filter(t => matches(`${t.label} ${t.desc}`, q)) : []

  return (
    <>
      <Frame path={path}>
        <div className="row">
          <h1 className="grow">{starred ? 'מועדפים' : q ? 'תוצאות החיפוש' : 'המסמכים שלי'}</h1>
          {switcher}
        </div>
        {!starred && !q && (
          <div style={{ marginTop: 18 }}><Shelf tone="mint" tools={FRONT.map(id => toolById(id)!)} play /></div>
        )}
        {tools.length > 0 && <div className="tl" style={{ marginTop: 20 }}>{tools.map(t => <ToolRow key={t.id} tool={t} />)}</div>}
        {!starred && (documents.length > 0 || filing.folders.length > 0) && <div style={{ marginTop: 22 }}><Folders query={q} /></div>}
        {!starred && !q ? <h2>אחרונים</h2> : <div style={{ height: 18 }} />}
        {!q && options.length > 0 && <div style={{ marginBottom: 16 }}><Marks label="תגיות" value={tag} options={options} onChange={setTag} /></div>}
        <DocGrid docs={docs} cards={cards} choice={choice} empty={loaded && !tools.length && (
          <>
            {!q && <Art name={starred ? 'star' : 'open'} play />}
            <b>{q ? 'אין מסמך או כלי בשם הזה' : starred ? 'עוד אין מועדפים' : 'עוד אין כאן מסמכים'}</b>
            <span>{q ? '' : starred ? 'הכוכב שליד שם המסמך מוסיף אותו לכאן.' : 'גוררים לכאן קובץ, או לוחצים על פתיחת קובץ.'}</span>
          </>
        )} />
        {isNative && q && !starred && <DeviceHits q={q} cards={cards} />}
        <About />
      </Frame>
      <DocBar docs={docs} choice={choice} />
    </>
  )
}
