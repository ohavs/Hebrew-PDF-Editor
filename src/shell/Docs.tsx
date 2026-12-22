import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePDFStore, useUIStore, usePick } from '../store'
import { useFiling } from '../store/filing'
import { useLibrary } from '../store/library'
import { getSession, sessionBytes, type SessionMeta } from '../utils/sessions'
import { embedAnnotationsIntoPdf, shareOrDownload } from '../utils/pdfExport'
import { keepPassword, lock, passwordOf } from '../utils/lock'
import { askToUnlock } from '../components/ui/PromptDialog'
import { persistCurrentSession, persisted } from '../store/keep'
import { useDocuments, isOpen, renameDocument, trashDocument } from '../hooks/useDocuments'
import { Icon, type IconName } from '../ui/Icon'
import { Sheet } from '../ui/Sheet'
import { fileAway } from './Filing'

export function timeAgo(ts: number): string {
  const min = Math.floor((Date.now() - ts) / 60000)
  if (min < 1) return 'ממש עכשיו'
  if (min < 60) return min === 1 ? 'לפני דקה' : `לפני ${min} דקות`
  const hours = Math.floor(min / 60)
  if (hours < 24) return hours === 1 ? 'לפני שעה' : hours === 2 ? 'לפני שעתיים' : `לפני ${hours} שעות`
  const days = Math.floor(hours / 24)
  if (days < 30) return days === 1 ? 'אתמול' : days === 2 ? 'לפני יומיים' : `לפני ${days} ימים`
  return new Date(ts).toLocaleDateString('he-IL')
}
export const pagesText = (n: number) => n === 1 ? 'עמוד אחד' : `${n} עמודים`

/** A saved document as a finished file, with everything done to it drawn in. One that has a password asks for it, and
    comes out `closed` with it or without it. Null for whoever would rather not say. */
export async function asFile(id: string, closed = false): Promise<File | null> {
  // An open one with what was done to it a moment ago
  const open = useLibrary.getState().documents.some(d => d.id === id && isOpen(d))
  await (open ? persistCurrentSession() : persisted())
  const s = await getSession(id)
  if (!s) throw new Error('document is gone')
  const { watermark = null, pageNumbers = null } = s as { watermark?: any; pageNumbers?: any }
  const kept = new Uint8Array(await sessionBytes(s))
  if (open) keepPassword(kept, passwordOf(usePDFStore.getState().pdfBytes))
  const plain = await askToUnlock(kept)
  if (!plain) return null
  const bytes = await embedAnnotationsIntoPdf(
    plain, s.annotations as any, s.formFields as any, s.pageInfos as any, s.pageOrder, { watermark, pageNumbers })
  const password = closed && passwordOf(kept)
  return new File([(password ? await lock(bytes, password) : bytes) as BlobPart], s.name, { type: 'application/pdf' })
}

/** What can be done with a document from any list. */
export function useDocActions() {
  const navigate = useNavigate()
  const { openSaved } = useDocuments()
  const { addToast, confirm, promptText } = usePick(useUIStore, 'addToast', 'confirm', 'promptText')

  const open = (d: SessionMeta, e?: React.MouseEvent) => {
    const picture = e?.currentTarget.closest('[data-doc]')?.querySelector<HTMLElement>('.pg')
    if (picture && d.thumbnail) useLibrary.getState().setHero({ src: d.thumbnail, from: picture.getBoundingClientRect() })
    openSaved(d)
  }
  return {
    open,
    print: (d: SessionMeta) => openSaved(d, '/print'),
    use: (d: SessionMeta, tool: string) => openSaved(d, null).then(ok => ok && navigate(`/tools/${tool}`)),
    share: async (d: SessionMeta) => {
      try {
        const file = await asFile(d.id, true)
        if (!file) return
        const how = await shareOrDownload(new Uint8Array(await file.arrayBuffer()), d.name)
        if (how === 'downloaded') addToast('הקובץ ירד', 'success')
      } catch (e) { console.error(e); addToast('שגיאה בשיתוף', 'error') }
    },
    rename: async (d: SessionMeta) => {
      const base = d.name.replace(/\.pdf$/i, ''), to = await promptText({ title: 'שם המסמך', value: base, suffix: '.pdf', confirmLabel: 'שמירה' })
      if (!to || to === base) return
      try {
        const now = await renameDocument(d.name, to)
        if (!now) addToast('המסמך לא נמצא', 'error')
        else if (now.replace(/\.pdf$/i, '') !== to.replace(/\.pdf$/i, '')) addToast(`השם תפוס, המסמך נקרא "${now.replace(/\.pdf$/i, '')}"`, 'info')
      } catch (e) { console.error(e); addToast('השם לא השתנה', 'error') }
    },
    remove: async (docs: SessionMeta[]) => {
      const one = docs.length === 1
      const ok = await confirm({
        title: one ? 'מחיקת מסמך' : `מחיקת ${docs.length} מסמכים`,
        message: one ? `"${docs[0].name}" יעבור לסל המחזור ויישמר בו 30 יום. קבצים שכבר שמרת במכשיר לא נמחקים.` : 'המסמכים יעברו לסל המחזור ויישמרו בו 30 יום. קבצים שכבר שמרת במכשיר לא נמחקים.',
        confirmLabel: 'מחק', danger: true,
      })
      if (!ok) return false
      try {
        const ids: string[] = []
        for (const d of docs) { const id = await trashDocument(d); if (id) ids.push(id) }
        addToast(one ? 'המסמך הועבר לסל המחזור' : 'המסמכים הועברו לסל המחזור', 'info',
          async () => { for (const id of ids) await useLibrary.getState().restore(id) })
      } catch (e) { console.error(e); addToast('המחיקה לא הושלמה', 'error') }
      return true
    },
  }
}

export const Thumb: React.FC<{ d: Pick<SessionMeta, 'thumbnail'> }> = ({ d }) => (
  <span className="pg">{d.thumbnail ? <img src={d.thumbnail} alt="" draggable={false} /> : <Icon name="file" size={18} />}</span>
)

export const Star: React.FC<{ id: string }> = ({ id }) => {
  const on = useLibrary(s => s.starred.includes(id))
  return (
    <button type="button" className={`ib star ${on ? 'on' : ''}`} aria-label="מועדף" aria-pressed={on} onClick={() => useLibrary.getState().toggleStar(id)}>
      <Icon name="star" />
    </button>
  )
}

/** Under a document's name: its tags, how long it is and when it was used. */
export const DocNote: React.FC<{ d: SessionMeta }> = ({ d }) => {
  const tags = useFiling(s => s.of[d.id]?.tags)
  return <>{[...(tags?.length ? [tags.map(t => `#${t}`).join(' ')] : []), pagesText(d.pageCount), timeAgo(d.updatedAt)].join(' · ')}</>
}

/** A document as a row: name, pages, when. */
export const DocRow: React.FC<{ d: SessionMeta; onOpen: (e: React.MouseEvent) => void; children?: React.ReactNode; i?: number }> = ({ d, onOpen, children, i }) => (
  <div className="f" data-doc={d.id} style={{ '--i': i } as React.CSSProperties}>
    <button type="button" className="row grow" onClick={onOpen}>
      <span className="th"><Thumb d={d} /></span>
      <span className="grow"><b className="el">{d.name}</b><span className="m el"><DocNote d={d} /></span></span>
    </button>
    {children}
  </div>
)

/** Rows with a star and a menu, for the phone. */
export const DocList: React.FC<{ docs: SessionMeta[]; empty: React.ReactNode }> = ({ docs, empty }) => {
  const act = useDocActions()
  const [menu, setMenu] = useState<SessionMeta | null>(null)
  // The sheet keeps its text while it slides away
  const [shown, setShown] = useState<SessionMeta | null>(null)
  const loaded = useLibrary(s => s.loaded)
  if (!docs.length) return loaded ? <div className="empty">{empty}</div> : null
  const item = (icon: IconName, label: string, run: () => void) => (
    <button type="button" onClick={() => { setMenu(null); run() }}><Icon name={icon} size={24} /><b>{label}</b></button>
  )
  return (
    <>
      <div className="stack rise">
        {docs.map((d, i) => (
          <DocRow key={d.id} d={d} i={i} onOpen={e => act.open(d, e)}>
            <Star id={d.id} />
            <button type="button" className="ib" aria-label={`עוד על ${d.name}`} onClick={() => { setShown(d); setMenu(d) }}><Icon name="more" /></button>
          </DocRow>
        ))}
      </div>
      <Sheet open={!!menu} onClose={() => setMenu(null)} label={shown?.name ?? ''}>
        {shown && <>
          <h2 className="el">{shown.name}</h2>
          <div className="menu">
            {item('share', 'שיתוף', () => act.share(shown))}
            {item('print', 'הדפסה', () => act.print(shown))}
            {item('pages', 'ארגון דפים', () => act.use(shown, 'organize'))}
            {item('pen', 'שינוי שם', () => act.rename(shown))}
            {item('folder', 'תיקייה ותגיות', () => fileAway([shown]))}
            {item('trash', 'מחיקה', () => act.remove([shown]))}
          </div>
        </>}
      </Sheet>
    </>
  )
}
