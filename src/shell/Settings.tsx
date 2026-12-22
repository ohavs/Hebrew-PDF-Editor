import React, { useState } from 'react'
import { useUIStore, usePick } from '../store'
import { Icon } from '../ui/Icon'
import { Seg, Toggle } from '../ui/controls'
import { SignatureModal } from '../components/tools/SignatureModal'
import { InstallButton } from '../components/ui/InstallButton'
import { DefaultApp } from '../native/DefaultApp'
import { isNative } from '../native/host'
import { About } from './Home'
import { Frame } from './Shell'

/** The same settings, on their own page and inside the editor. */
export const SettingsBody: React.FC = () => {
  const {
    darkMode, toggleDarkMode, authorName, setAuthorName, autoSaveInterval, setAutoSaveInterval,
    dateFormat, setDateFormat, savedSignatures, removeSavedSignature, confirm,
  } = usePick(useUIStore, 'darkMode', 'toggleDarkMode', 'authorName', 'setAuthorName', 'autoSaveInterval', 'setAutoSaveInterval', 'dateFormat', 'setDateFormat', 'savedSignatures', 'removeSavedSignature', 'confirm')
  const [signing, setSigning] = useState(false)
  return (
    <div className="stack" style={{ maxWidth: 640, gap: 10 }}>
      <div className="f"><Icon name="moon" size={24} /><span className="grow"><b>מצב כהה</b></span><Toggle label="מצב כהה" checked={darkMode} onChange={toggleDarkMode} /></div>
      {isNative && <DefaultApp />}
      <div className="f" style={{ flexWrap: 'wrap' }}>
        <Icon name="sign" size={24} />
        <span className="grow"><b style={{ display: 'block' }}>החתימות שלי</b><span className="m">{savedSignatures.length ? 'מוכנות להוספה לכל מסמך' : 'חתימה שתיצור כאן תחכה לך בעורך'}</span></span>
        <button type="button" className="pill" onClick={() => setSigning(true)}><Icon name="plus" />חתימה חדשה</button>
        {savedSignatures.map(s => (
          <span key={s.id} className="row" style={{ width: '100%', gap: 12 }}>
            <img src={s.imageData} alt="" style={{ height: 44, maxWidth: 140, objectFit: 'contain', background: '#fff', borderRadius: 10, padding: 5 }} />
            <span className="grow el">{s.name}</span>
            <button type="button" className="ib" aria-label={`מחיקת החתימה ${s.name}`} onClick={async () => { if (await confirm({ title: 'מחיקת חתימה', message: `החתימה "${s.name}" תימחק לתמיד. מסמכים שכבר נחתמו בה לא ישתנו.`, confirmLabel: 'מחק', danger: true })) removeSavedSignature(s.id) }}><Icon name="trash" /></button>
          </span>
        ))}
        {signing && <SignatureModal saveOnly onClose={() => setSigning(false)} />}
      </div>
      <label className="f"><Icon name="note" size={24} /><b>מחבר</b><input className="t grow" value={authorName} onChange={e => setAuthorName(e.target.value)} placeholder="השם שיופיע בהערות" /></label>
      <div className="f">
        <Icon name="down" size={24} />
        <span className="grow">
          <b>שמירה אוטומטית כל {autoSaveInterval} שניות</b>
          <input type="range" min="10" max="120" step="5" value={autoSaveInterval} aria-label="מרווח שמירה בשניות" onChange={e => setAutoSaveInterval(+e.target.value)} style={{ width: '100%' }} />
        </span>
      </div>
      <div className="f"><Icon name="calendar" size={24} /><span className="grow"><b style={{ display: 'block' }}>תאריך</b><span className="m">לכפתור "התאריך של היום" בכתיבת טקסט</span></span>
        <div style={{ width: 170 }}><Seg value={dateFormat} options={[{ value: 'gregorian', label: 'לועזי' }, { value: 'hebrew', label: 'עברי' }]} onChange={setDateFormat} /></div></div>
    </div>
  )
}

export const SettingsPage: React.FC<{ path: string }> = ({ path }) => (
  <Frame path={path}>
    <h1 style={{ marginBottom: 16 }}>הגדרות</h1>
    <SettingsBody />
    <div style={{ marginTop: 10, maxWidth: 640 }}><InstallButton className="pill" wide /></div>
    <div style={{ maxWidth: 640 }}><About /></div>
  </Frame>
)
