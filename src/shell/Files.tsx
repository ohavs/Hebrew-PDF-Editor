import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLibrary } from '../store/library'
import { matches } from '../utils/match'
import { Icon } from '../ui/Icon'
import { Seg } from '../ui/controls'
import { Bin } from './Bin'
import { DocList } from './Docs'
import { Frame, pickFile } from './Shell'

/** On the phone: everything that was opened here, and the bin. */
export const FilesPage: React.FC<{ path: string }> = ({ path }) => {
  const navigate = useNavigate()
  const documents = useLibrary(s => s.documents)
  const [show, setShow] = useState<'all' | 'bin'>(path === '/bin' ? 'bin' : 'all')
  const [q, setQ] = useState('')
  const docs = documents.filter(d => matches(d.name, q))
  return (
    <Frame path={path}>
      <h1>נפתחו לאחרונה</h1>
      <label className="srch">
        <Icon name="search" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="חיפוש בקבצים" aria-label="חיפוש בקבצים" />
        {q && <button type="button" aria-label="ניקוי החיפוש" onClick={() => setQ('')}><Icon name="x" size={18} /></button>}
      </label>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="pill grow" onClick={() => navigate('/create')}><Icon name="plus" />מסמך חדש</button>
        <button type="button" className="pill dark-pill grow" onClick={pickFile}><Icon name="open" />פתיחת קובץ</button>
      </div>
      <div style={{ marginBottom: 14 }}>
        <Seg<'all' | 'bin'> value={show} options={[{ value: 'all', label: 'הכול' }, { value: 'bin', label: 'סל המחזור' }]} onChange={setShow} />
      </div>
      {show === 'bin' ? <Bin /> : (
        <DocList docs={docs} empty={
          q ? <b>אין קובץ בשם הזה</b>
            : <><b>עוד אין כאן קבצים</b><span>כל קובץ שנפתח יופיע כאן.</span></>} />
      )}
    </Frame>
  )
}
