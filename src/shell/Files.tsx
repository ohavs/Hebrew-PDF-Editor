import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { filedAs, useFiling } from '../store/filing'
import { useLibrary } from '../store/library'
import { matches } from '../utils/match'
import { Icon } from '../ui/Icon'
import { Seg } from '../ui/controls'
import { Bin } from './Bin'
import { DocList } from './Docs'
import { Folders, Marks, useTags } from './Filing'
import { Frame, pickFile } from './Shell'

/** The phone's document list. */
export const FilesPage: React.FC<{ path: string }> = ({ path }) => {
  const navigate = useNavigate()
  const { documents, starred } = useLibrary()
  const filing = useFiling()
  const [show, setShow] = useState<'all' | 'starred' | 'bin'>(path === '/starred' ? 'starred' : path === '/bin' ? 'bin' : 'all')
  const only = show === 'starred'
  const [q, setQ] = useState('')
  const { tag, setTag, options, tagged } = useTags(documents)

  const docs = (q.trim() || only ? documents : tagged).filter(d => (!only || starred.includes(d.id)) && matches(`${d.name} ${filedAs(d.id, filing)}`, q))
  return (
    <Frame path={path}>
      <h1>הקבצים שלי</h1>
      <label className="srch">
        <Icon name="search" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="חיפוש בקבצים" aria-label="חיפוש בקבצים" />
        {q && <button type="button" aria-label="ניקוי החיפוש" onClick={() => setQ('')}><Icon name="x" size={18} /></button>}
      </label>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="pill grow" onClick={() => navigate('/create')}><Icon name="plus" />מסמך חדש</button>
        <button type="button" className="pill dark-pill grow" onClick={pickFile}><Icon name="open" />פתיחת קובץ</button>
      </div>
      <div style={{ marginBottom: 14 }}>
        <Seg<'all' | 'starred' | 'bin'> value={show} options={[{ value: 'all', label: 'הכול' }, { value: 'starred', label: 'מועדפים' }, { value: 'bin', label: 'סל המחזור' }]} onChange={setShow} />
      </div>
      {show === 'bin' ? <Bin /> : (
        <div className="stack" style={{ gap: 16 }}>
          {!only && (documents.length > 0 || filing.folders.length > 0) && <Folders query={q} />}
          {!only && !q && options.length > 0 && <Marks label="תגיות" value={tag} options={options} onChange={setTag} />}
          <DocList docs={docs} empty={
            q ? <b>אין קובץ בשם הזה</b>
              : only ? <><b>עוד אין מועדפים</b><span>הכוכב שליד שם הקובץ מוסיף אותו לכאן.</span></>
                : <><b>עוד אין כאן קבצים</b><span>כל קובץ שנפתח יופיע כאן.</span></>} />
        </div>
      )}
    </Frame>
  )
}
