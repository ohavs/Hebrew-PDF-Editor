import React, { useEffect, useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../store'
import { Icon } from '../ui/Icon'
import { persistCurrentSession } from '../hooks/useSessions'
import { checkForUpdate, installUpdate, isAndroid, type UpdateInfo } from './host'

// Checked quietly once per launch; the home page mounts many times
let launchCheck: Promise<UpdateInfo | null> | undefined

/**
 * "Check for updates" on the home page. Turns into a highlighted "update
 * available" by itself; a failed quiet check (no network) says nothing.
 */
export const UpdateButton: React.FC<{ quiet?: boolean; className?: string; wide?: boolean }> = ({ quiet, className = 'pill', wide }) => {
  const { addToast, confirm } = usePick(useUIStore, 'addToast', 'confirm')
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [busy, setBusy] = useState<'checking' | number | null>(null)

  useEffect(() => {
    launchCheck ??= checkForUpdate()
    launchCheck.then(setUpdate, e => console.warn('update check failed', e))
  }, [])

  const install = async (found: UpdateInfo) => {
    const ok = await confirm({
      title: `עדכון לגרסה ${found.version}`,
      message: `${found.notes}\n\n${isAndroid
        ? 'לאחר ההורדה המכשיר יבקש אישור להתקין.'
        : 'האפליקציה תיסגר, תתעדכן ותיפתח מחדש.'} עבודה פתוחה נשמרת.`.trim(),
      confirmLabel: 'עדכן עכשיו',
    })
    if (!ok) return
    setBusy(0)
    try {
      if (usePDFStore.getState().hasUnsavedChanges) await persistCurrentSession()
      await installUpdate(setBusy)
    } catch (e) {
      console.error(e)
      addToast('העדכון נכשל. בדוק את החיבור לאינטרנט ונסה שוב.', 'error')
    } finally { setBusy(null) }
  }

  const onClick = async () => {
    if (update) return install(update)
    setBusy('checking')
    try {
      const found = await checkForUpdate()
      setUpdate(found)
      if (!found) addToast(`מותקנת הגרסה האחרונה (${__APP_VERSION__})`, 'success')
    } catch (e) {
      console.error(e)
      addToast('לא ניתן לבדוק עדכונים כרגע', 'error')
    } finally { setBusy(null) }
  }

  // In a header it speaks up only when there is something to install
  if (quiet && !update) return null
  return (
    <button type="button" className={`${className} ${update ? 'mint hot' : ''}`} style={wide ? { width: '100%', minHeight: 50 } : undefined} onClick={onClick} disabled={busy !== null}>
      <Icon name="down" />
      {busy === 'checking' ? 'בודק…'
        : busy !== null ? `מוריד ${Math.round(busy * 100)}%`
        : update ? `עדכון לגרסה ${update.version}`
        : 'בדוק עדכונים'}
    </button>
  )
}
