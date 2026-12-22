import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { filedAs, useFiling } from '../store/filing'
import { useLibrary } from '../store/library'
import { isNative } from '../native/host'
import { matches } from '../utils/match'
import { Icon } from '../ui/Icon'
import { Seg } from '../ui/controls'
import { Bin } from './Bin'
import { DEVICE, DeviceFiles, useKept } from './Device'
import { DocList } from './Docs'
import { Folders, Marks, useTags } from './Filing'
import { Frame, pickFile } from './Shell'

/** The addresses that are one screen on the phone, with a switch between them. */
export const FILES = ['/files', '/starred', '/device', '/bin']

const STARS = '\u2605'

/** The phone's files: the documents of the app, everything on the phone, and the recycle bin. */
export const FilesPage: React.FC<{ path: string }> = ({ path }) => {
  const navigate = useNavigate()
  const { documents, starred } = useLibrary()
  const filing = useFiling()
  const show = path === '/starred' || (path === '/device' && !isNative) ? '/files' : path
  const { kept } = useKept()
  const [q, setQ] = useState(kept.q ?? '')
  const [stars, setStars] = useState(path === '/starred')
  const { tag, setTag, options, tagged } = useTags(documents)

  const docs = q.trim() ? documents.filter(d => matches(`${d.name} ${filedAs(d.id, filing)}`, q)) : stars ? documents.filter(d => starred.includes(d.id)) : tagged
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
        <Seg value={show} onChange={to => navigate(to, { replace: true })} options={[
          { value: '/files', label: 'באפליקציה' }, ...(isNative ? [{ value: '/device', label: DEVICE.short }] : []), { value: '/bin', label: 'סל המחזור' }]} />
      </div>
      {show === '/bin' ? <Bin /> : show === '/device' ? <DeviceFiles q={q} /> : (
        <div className="stack" style={{ gap: 16 }}>
          {(documents.length > 0 || filing.folders.length > 0) && <Folders query={q} />}
          {!q && documents.length > 0 && (
            <Marks label="מה להציג" value={stars ? STARS : tag} options={[{ value: STARS, label: 'מועדפים' }, ...options]}
              onChange={v => { setStars(v === STARS); setTag(v === STARS ? null : v) }} />
          )}
          <DocList docs={docs} empty={
            q ? <b>אין קובץ בשם הזה</b>
              : stars ? <><b>עוד אין מועדפים</b><span>הכוכב שליד שם הקובץ מוסיף אותו לכאן.</span></>
                : <><b>עוד אין כאן קבצים</b><span>כל קובץ שנפתח יופיע כאן.</span></>} />
        </div>
      )}
    </Frame>
  )
}
