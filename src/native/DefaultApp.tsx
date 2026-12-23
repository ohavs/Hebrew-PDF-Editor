import React, { useEffect, useState } from 'react'
import { Icon } from '../ui/Icon'
import { useUIStore } from '../store'
import { isAndroid, isDefaultApp, chooseDefaultApp } from './host'

/** Whether PDF files open here, and the way to make them. */
export const DefaultApp: React.FC = () => {
  const [mine, setMine] = useState<boolean | null>(null)
  useEffect(() => {
    // The choice is made on the system's own screen; look again on the way back
    const look = () => { if (document.visibilityState === 'visible') isDefaultApp().then(setMine, console.error) }
    look()
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    return () => { window.removeEventListener('focus', look); document.removeEventListener('visibilitychange', look) }
  }, [])
  const choose = () => chooseDefaultApp().catch(e => { console.error(e); useUIStore.getState().addToast('לא ניתן לפתוח את הגדרות המערכת', 'error') })
  return (
    <div className="f">
      <Icon name="file" size={24} />
      <span className="grow">
        <b style={{ display: 'block' }}>פתיחת קובצי PDF כאן</b>
        <span className="m">{mine ? 'זו אפליקציית ברירת המחדל'
          : isAndroid ? 'פותחים קובץ, בוחרים PDFresh ואז "תמיד"' : 'בוחרים את PDFresh בהגדרות Windows'}</span>
      </span>
      {mine === false && <button type="button" className="pill" onClick={choose}>הגדרה</button>}
    </div>
  )
}
