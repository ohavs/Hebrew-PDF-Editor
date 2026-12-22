import React, { useEffect, useState } from 'react'
import { usePDFStore, useUIStore } from '../store'
import { persistCurrentSession } from '../hooks/useSessions'
import { checkForUpdate, installUpdate, isAndroid, type UpdateInfo } from './host'

// Checked quietly once per launch; the home page mounts many times
let launchCheck: Promise<UpdateInfo | null> | undefined

/**
 * "Check for updates" on the home page. Turns into a highlighted "update
 * available" by itself; a failed quiet check (no network) says nothing.
 */
export const UpdateButton: React.FC = () => {
  const { addToast, confirm } = useUIStore()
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

  return (
    <button
      onClick={onClick}
      disabled={busy !== null}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6,
        background: update ? 'var(--color-mint)' : 'transparent',
        color: update ? 'var(--color-ink-black)' : 'var(--color-graphite)',
        border: `1.5px solid ${update ? 'transparent' : 'var(--color-border)'}`,
        borderRadius: 8, padding: '7px 14px',
        fontSize: 13.5, fontWeight: update ? 700 : 500,
        cursor: busy !== null ? 'default' : 'pointer',
        fontFamily: 'var(--font-body)', minHeight: 0,
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {busy === 'checking' ? 'בודק…'
        : busy !== null ? `מוריד ${Math.round(busy * 100)}%`
        : update ? `עדכון לגרסה ${update.version}`
        : 'בדוק עדכונים'}
    </button>
  )
}
