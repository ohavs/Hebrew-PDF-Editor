import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { create } from 'zustand'
import { useUIStore } from '../store'
import { tagsOf, useFiling, type Folder } from '../store/filing'
import { useLibrary } from '../store/library'
import { matches } from '../utils/match'
import type { SessionMeta } from '../utils/sessions'
import { FolderArt } from '../ui/Art'
import { Icon } from '../ui/Icon'
import { Sheet } from '../ui/Sheet'
import { IconButton } from '../ui/controls'
import { useIsMobile } from '../hooks/useIsMobile'
import { DocList } from './Docs'
import { DocBar, DocGrid } from './DeskDocs'
import { useCards, useChoice } from './Grid'
import { Frame } from './Shell'

const askName = (title: string, value: string, confirmLabel: string) => useUIStore.getState().promptText({ title, value, confirmLabel })
async function newFolder(): Promise<string | null> {
  const name = await askName('שם התיקייה', '', 'יצירה')
  return name && useFiling.getState().addFolder(name)
}

export const docsText = (n: number) => n === 0 ? 'ריקה' : n === 1 ? 'מסמך אחד' : `${n} מסמכים`

// What is dragged from the list of documents to a folder
const DOCS = 'application/x-documents'
export const dragDocs = (ids: string[]) => (e: React.DragEvent) => {
  e.dataTransfer.setData(DOCS, JSON.stringify(ids))
  e.dataTransfer.effectAllowed = 'move'
}

function putAway(docs: string[], folder: Folder) {
  const { of, putIn } = useFiling.getState()
  const was = docs.map(id => [id, of[id]?.folder] as const).filter(([, f]) => f !== folder.id)
  if (!was.length) return
  putIn(docs, folder.id)
  useUIStore.getState().addToast(`${was.length === 1 ? 'המסמך' : 'המסמכים'} בתיקייה "${folder.name}"`, 'success', () => was.forEach(([id, f]) => putIn([id], f ?? null)))
}

/** The folders, each with the first pages of what is in it. On a PC documents can be dropped into them. */
export const Folders: React.FC<{ query?: string }> = ({ query = '' }) => {
  const navigate = useNavigate()
  const { folders, of } = useFiling()
  const documents = useLibrary(s => s.documents)
  const phone = useIsMobile()
  const [over, setOver] = useState<string | null>(null), [all, setAll] = useState(false)
  const fit = query ? folders.filter(f => matches(f.name, query)) : folders
  // Two rows of them, so that the documents are not pushed off the phone's screen
  const shown = phone && !all && fit.length > 6 ? fit.slice(0, 5) : fit
  if (query && !shown.length) return null
  if (!folders.length) return (
    <button type="button" className="tool-go line" onClick={newFolder}>
      <FolderArt pages={[]} size={58} /><span className="grow"><b>תיקייה חדשה</b><span className="m">לסדר מסמכים לפי נושא</span></span>
    </button>
  )
  return <>
    {phone && !query && <div className="row"><b className="grow">תיקיות</b><button type="button" className="pill" onClick={newFolder}><Icon name="plus" />תיקייה חדשה</button></div>}
    <div className="folders">
      {shown.map(f => {
        const inside = documents.filter(d => of[d.id]?.folder === f.id)
        return (
          <button key={f.id} type="button" className={`tool-go ${over === f.id ? 'over' : ''}`} onClick={() => navigate(`/folder/${f.id}`)}
            onDragOver={e => { if (e.dataTransfer.types.includes(DOCS)) { e.preventDefault(); if (over !== f.id) setOver(f.id) } }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null) }}
            onDrop={e => { setOver(null); const docs = e.dataTransfer.getData(DOCS); if (docs) { e.preventDefault(); putAway(JSON.parse(docs), f) } }}>
            <FolderArt pages={inside.map(d => d.thumbnail)} />
            <span className="names"><b className="el">{f.name}</b><span className="m">{docsText(inside.length)}</span></span>
          </button>
        )
      })}
      {shown.length < fit.length && <button type="button" className="tool-go" onClick={() => setAll(true)}>
        <FolderArt pages={['', '', '']} /><span className="names"><b>עוד {fit.length - shown.length}</b><span className="m">כל התיקיות</span></span>
      </button>}
      {!phone && !query && <button type="button" className="tool-go" onClick={newFolder}><FolderArt pages={[]} fresh /><b>תיקייה חדשה</b></button>}
    </div>
  </>
}

/** Narrows a list to what has one mark. `null` is everything. */
export const Marks = <T extends string>({ label, value, options, onChange }: {
  label: string; value: T | null; options: Array<{ value: T; label: React.ReactNode; count?: number }>; onChange: (v: T | null) => void
}) => (
  <div className="picks" role="group" aria-label={label}>
    <button type="button" aria-pressed={value === null} onClick={() => onChange(null)}>הכול</button>
    {options.map(o => (
      <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(value === o.value ? null : o.value)}>
        <span className="el">{o.label}</span>{o.count !== undefined && <small>{o.count}</small>}
      </button>
    ))}
  </div>
)

/** The tags of these documents to choose from, and the documents that have the chosen one. */
export function useTags(docs: SessionMeta[]) {
  const of = useFiling(s => s.of)
  const [tag, setTag] = useState<string | null>(null)
  const tags = tagsOf(docs, of)
  // The last document with it may have lost it meanwhile
  const at = tags.some(t => t.tag === tag) ? tag : null
  return {
    tag: at, setTag,
    options: tags.map(t => ({ value: t.tag, label: t.tag, count: t.count })),
    tagged: at === null ? docs : docs.filter(d => of[d.id]?.tags?.includes(at)),
  }
}

/** One folder: the same list, with only what is in it. */
export const FolderPage: React.FC<{ path: string }> = ({ path }) => {
  const id = path.split('/')[2]
  const navigate = useNavigate(), phone = useIsMobile()
  const { folders, of, renameFolder, removeFolder } = useFiling()
  const documents = useLibrary(s => s.documents), query = useLibrary(s => s.query)
  const { cards, switcher } = useCards(), choice = useChoice()
  // Its name stays while the screen of a folder that was removed is on its way out
  const now = folders.find(f => f.id === id), [folder, setFolder] = useState(now)
  if (now && now !== folder) setFolder(now)
  const { tag, setTag, options, tagged } = useTags(documents.filter(d => of[d.id]?.folder === id))
  const q = phone ? '' : query.trim().toLowerCase(), docs = q ? tagged.filter(d => d.name.toLowerCase().includes(q)) : tagged
  const up = phone ? '/files' : '/'
  // An old address
  useEffect(() => { if (!folder) navigate(up, { replace: true }) }, [folder, navigate, up])
  if (!folder) return <Frame path={path}>{null}</Frame>

  const rename = async () => { const name = await askName('שם התיקייה', folder.name, 'שמירה'); if (name) renameFolder(id, name) }
  const remove = () => {
    const back = removeFolder(id)
    navigate(up, { replace: true })
    useUIStore.getState().addToast('התיקייה נמחקה. המסמכים שהיו בה נשארו ברשימה', 'info', back)
  }
  const empty = q ? <b>אין כאן מסמך בשם הזה</b> : <>
    <FolderArt pages={[]} /><b>התיקייה ריקה</b>
    <span>{phone ? 'בתפריט שליד כל מסמך בוחרים "תיקייה ותגיות".' : 'גוררים לכאן מסמכים מהעמוד הראשי, או מסמנים אותם ובוחרים "תיקייה ותגיות".'}</span>
  </>
  return (
    <>
      <Frame path={path} back="/files">
        <div className="row">
          {!phone && <IconButton icon="back" label="חזרה" onClick={() => navigate('/')} />}
          <h1 className="grow el">{folder.name}</h1>
          <IconButton icon="pen" label="שינוי שם התיקייה" onClick={rename} />
          <IconButton icon="trash" label="מחיקת התיקייה" onClick={remove} />
          {!phone && switcher}
        </div>
        {options.length > 0 && <div style={{ marginTop: 14 }}><Marks label="תגיות" value={tag} options={options} onChange={setTag} /></div>}
        <div style={{ height: 18 }} />
        {phone ? <DocList docs={docs} empty={empty} /> : <DocGrid docs={docs} cards={cards} choice={choice} empty={empty} />}
      </Frame>
      {!phone && <DocBar docs={docs} choice={choice} />}
    </>
  )
}

const useSheet = create<{ docs: SessionMeta[]; open: boolean }>()(() => ({ docs: [], open: false }))
/** Opens "folder and tags" for these documents. */
export const fileAway = (docs: SessionMeta[]) => useSheet.setState({ docs, open: true })

export const FilingSheet: React.FC = () => {
  const { docs, open } = useSheet()
  const close = () => useSheet.setState({ open: false })
  const title = docs.length === 1 ? docs[0].name : `${docs.length} מסמכים`
  return <Sheet open={open} onClose={close} label="תיקייה ותגיות"><h2 className="el">{title}</h2><FilingBody docs={docs} onDone={close} /></Sheet>
}

const FilingBody: React.FC<{ docs: SessionMeta[]; onDone: () => void }> = ({ docs, onDone }) => {
  const { folders, of, putIn, setTag } = useFiling()
  const documents = useLibrary(s => s.documents)
  const ids = docs.map(d => d.id)
  const [text, setText] = useState('')
  // One taken off its last document stays to be put back, until the sheet closes
  const [seen] = useState(() => tagsOf(documents, of).map(t => t.tag)), [added, setAdded] = useState<string[]>([])
  const tags = [...new Set([...seen, ...added])]
  const has = (tag: string) => ids.every(id => of[id]?.tags?.includes(tag))
  const isIn = (folder: string | undefined) => ids.every(id => of[id]?.folder === folder)
  const add = () => {
    const tag = text.trim().replace(/^#+\s*/, '')
    if (!tag) return
    const known = tags.find(t => t.toLowerCase() === tag.toLowerCase()) ?? tag
    setAdded(a => [...a, known])
    setTag(ids, known, true)
    setText('')
  }
  return (
    <>
      <b>תיקייה</b>
      <div className="picks" role="group" aria-label="תיקייה">
        <button type="button" aria-pressed={isIn(undefined)} onClick={() => putIn(ids, null)}>בלי תיקייה</button>
        {folders.map(f => <button key={f.id} type="button" aria-pressed={isIn(f.id)} onClick={() => putIn(ids, f.id)}><span className="el">{f.name}</span></button>)}
        <button type="button" className="fresh" onClick={async () => { const id = await newFolder(); if (id) putIn(ids, id) }}><Icon name="plus" size={18} />תיקייה חדשה</button>
      </div>
      <b>תגיות</b>
      {tags.length > 0 && <div className="picks" role="group" aria-label="תגיות">
        {tags.map(t => <button key={t} type="button" aria-pressed={has(t)} onClick={() => setTag(ids, t, !has(t))}><span className="el">{t}</span></button>)}
      </div>}
      <form className="row" onSubmit={e => { e.preventDefault(); add() }}>
        <input className="t grow" value={text} maxLength={40} placeholder="תגית חדשה, למשל: חשבונות" aria-label="תגית חדשה" onChange={e => setText(e.target.value)} />
        <button type="submit" className="pill" style={{ minHeight: 52 }} disabled={!text.trim()}>הוספה</button>
      </form>
      <button type="button" className="cta" onClick={() => { add(); onDone() }}>סיום</button>
    </>
  )
}
