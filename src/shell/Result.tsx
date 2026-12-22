import React, { useEffect, useState } from 'react'
import * as m from 'motion/react-m'
import { useDocuments } from '../hooks/useDocuments'
import { useUIStore } from '../store'
import { useLibrary, type Result as Done } from '../store/library'
import { toolById } from '../tools/catalog'
import { shareOrDownload } from '../utils/pdfExport'
import { isNative } from '../native/host'
import { Cta } from '../ui/controls'
import { Icon, iconPath } from '../ui/Icon'
import { Sheet } from '../ui/Sheet'
import { tap, touch } from '../ui/motion'

const size = (n: number) => n < 1024 * 1024 ? `${Math.ceil(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

/** A finished job: what came out, and what to do with it next. */
export const ResultSheet: React.FC = () => {
  const { result, closeResult } = useLibrary()
  const { openBytes } = useDocuments()
  // Its text stays while it slides away
  const [shown, setShown] = useState<Done | null>(null)
  useEffect(() => { if (result) { setShown(result); if (result.names.length === 1) tap(18) } }, [result])
  const r = result ?? shown
  const pdf = r?.blob && /\.pdf$/i.test(r.names[0]) ? r.blob : null
  const go = async (to: string) => { closeResult(); await openBytes(await pdf!.arrayBuffer(), r!.names[0], to) }
  const share = async () => {
    try { await shareOrDownload(new Uint8Array(await pdf!.arrayBuffer()), r!.names[0]) }
    catch (e) { console.error(e); useUIStore.getState().addToast('שגיאה בשיתוף', 'error') }
  }
  return (
    <Sheet open={!!result} onClose={closeResult} label="הפעולה הסתיימה">
      {r && <>
        <div className="done">
          <m.div className="o" initial={{ scale: 0.3 }} animate={{ scale: 1 }} transition={{ ...touch, delay: 0.08 }}>
            <svg className="i" width="46" height="46" viewBox="0 0 24 24" aria-hidden="true">
              <m.path d={iconPath('check')} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.38, delay: 0.24, ease: [0.23, 1, 0.32, 1] }} />
            </svg>
          </m.div>
          <h2>{toolById(r.tool)?.done || 'מוכן'}</h2>
          <b>{r.names.length === 1 ? r.names[0] : `${r.names.length} קבצים`}</b>
          <span className="m">{r.blob ? `${size(r.blob.size)} · ` : ''}{isNative ? 'נשמר בתיקיית ההורדות' : 'ירד למכשיר'}</span>
        </div>
        {pdf ? <>
          <Cta onClick={() => go('/editor')}>פתיחה</Cta>
          <div className="row">
            <button type="button" className="pill grow" style={{ minHeight: 50 }} onClick={share}><Icon name="share" />שיתוף</button>
            <button type="button" className="pill grow" style={{ minHeight: 50 }} onClick={() => go('/print')}><Icon name="print" />הדפסה</button>
          </div>
          <button type="button" className="pill" style={{ minHeight: 50, width: '100%' }} onClick={() => go('/tools')}><Icon name="tools" />כלי נוסף על הקובץ הזה</button>
        </> : <Cta onClick={closeResult}>סיום</Cta>}
      </>}
    </Sheet>
  )
}
