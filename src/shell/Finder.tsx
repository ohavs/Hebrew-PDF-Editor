import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { create } from 'zustand'
import { useDocuments } from '../hooks/useDocuments'
import { look, useDevice, whereIs } from '../native/device'
import { isNative } from '../native/host'
import { EDIT_TOOLS } from '../components/editor/tools'
import { search } from '../read/find'
import { usePDFStore, useUIStore } from '../store'
import { filedAs, useFiling } from '../store/filing'
import { favouriteTools, useLibrary } from '../store/library'
import type { ToolType } from '../store/types'
import { TOOLS, toolById, type ToolId } from '../tools/catalog'
import { Art, FolderArt } from '../ui/Art'
import { Icon, type IconName } from '../ui/Icon'
import { Sheet } from '../ui/Sheet'
import { DEVICE, LookThumb, useDeviceActions } from './Device'
import { Thumb, pagesText, timeAgo } from './Docs'
import { docsText } from './Filing'
import { matches, tidy, wordsOf } from '../utils/match'

export const useFinder = create<{ open: boolean }>()(() => ({ open: false }))
export const openFinder = () => useFinder.setState({ open: true })
const close = () => useFinder.setState({ open: false })

/** Other words people have for the tools. */
const ALSO: Partial<Record<ToolId, string>> = {
  organize: 'סדר סיבוב לסובב מחיקת דף למחוק organize rotate', merge: 'איחוד לאחד חיבור לחבר צירוף merge combine', split: 'לפצל חיתוך הפרדה split',
  extract: 'הוצאה לחלץ extract', reverse: 'הפוך reverse', 'page-numbers': 'מספרי עמוד מיספור numbers', 'to-image': 'jpg png תמונות', 'from-image': 'jpg png סריקה צילום',
  'to-word': 'docx וורד', 'from-word': 'docx וורד', 'to-excel': 'xlsx אקסל טבלה', unlock: 'סיסמא סיסמה נעול unlock password', sign: 'לחתום חתימות sign',
  compress: 'הקטנה להקטין כיווץ לכווץ גודל compress', watermark: 'watermark', compare: 'הבדלים להשוות compare', marks: 'הסרת חותמת',
}

interface Row { key: string; name: string; also?: string; note?: string; picture: React.ReactNode; run: () => void }
/** Every word has to be there; what starts with them comes first. */
function matching(rows: Row[], query: string): Row[] {
  const words = wordsOf(query)
  const score = (r: Row) => {
    const name = tidy(r.name), all = `${name} ${tidy(r.also ?? '')} ${tidy(r.note ?? '')}`
    if (!words.every(w => all.includes(w))) return -1
    return name.startsWith(words[0]) ? 3 : name.split(/[\s\-_.]+/).some(p => p.startsWith(words[0])) ? 2 : name.includes(words[0]) ? 1 : 0
  }
  return rows.map(r => [score(r), r] as const).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]).map(([, r]) => r)
}

/** One search for documents, tools and everything else, from anywhere: Ctrl+K. */
export const Finder: React.FC = () => {
  const open = useFinder(s => s.open)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.code !== 'KeyK' || e.shiftKey || e.altKey) return
      e.preventDefault()
      if (useFinder.getState().open) close()
      else if (!document.querySelector('.no-print:not([inert]) > .scrim, .modal-overlay')) openFinder()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return <Sheet open={open} onClose={close} label="חיפוש בכל מקום"><Everything /></Sheet>
}

const Everything: React.FC = () => {
  const navigate = useNavigate(), { pathname } = useLocation()
  const { documents, uses } = useLibrary()
  const { openSaved } = useDocuments()
  const filing = useFiling(), device = useDevice(s => s.files), { open: openFound } = useDeviceActions()
  useEffect(() => { look() }, [])
  const inDocument = usePDFStore(s => !!s.pdfDoc) && /^\/(editor|create)$/.test(pathname)
  const [query, setQuery] = useState(''), [at, setAt] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const typed = query.trim()

  const groups = useMemo(() => {
    const icon = (name: IconName) => <span className="ico"><Icon name={name} /></span>
    const ui = useUIStore.getState()
    const docs: Row[] = documents.map(d => ({ key: d.id, name: d.name, also: filedAs(d.id, filing), note: `${pagesText(d.pageCount)} · ${timeAgo(d.updatedAt)}`, picture: <span className="th"><Thumb d={d} /></span>, run: () => openSaved(d) }))
    const tool = (id: ToolId): Row => {
      const t = toolById(id)!
      // On an open document the tool comes to it, not the other way round
      return { key: id, name: t.label, note: t.desc, also: ALSO[id], picture: <Art name={id} size={46} />, run: () => { if (inDocument) { ui.setToolboxCategory(id); ui.setToolboxOpen(true) } else navigate(`/tools/${id}`) } }
    }
    const onPage: Row[] = inDocument ? Object.entries(EDIT_TOOLS).filter(([id]) => id !== 'select' && id !== 'image').map(([id, t]) => ({ key: `page-${id}`, name: t.label, note: t.hint, picture: icon(t.icon), run: () => ui.setTool(id as ToolType) })) : []
    const act = (key: string, name: string, i: IconName, run: () => void, also?: string): Row => ({ key, name, also, picture: icon(i), run })
    const actions = [
      act('new', 'מסמך חדש', 'plus', () => navigate('/create'), 'ריק דף חדש'),
      ...(inDocument ? [act('print', 'הדפסה', 'print', () => navigate('/print'), 'מדפסת להדפיס')] : [
        act('starred', 'מועדפים', 'star', () => navigate('/starred')),
        act('bin', 'סל המחזור', 'trash', () => navigate('/bin'), 'שנמחקו נמחק שחזור'),
      ]),
      ...(isNative ? [act('device', DEVICE.title, DEVICE.icon, () => navigate('/device'), 'כל הקבצים מכשיר תיקיות הורדות')] : []),
      act('settings', 'הגדרות', 'gear', () => inDocument ? ui.setSettingsOpen(true) : navigate('/settings'), 'החתימות שלי ברירת מחדל'),
      act('dark', ui.darkMode ? 'מצב בהיר' : 'מצב כהה', ui.darkMode ? 'sun' : 'moon', ui.toggleDarkMode, 'לילה צבע'),
    ]
    const folders: Row[] = filing.folders.map(f => {
      const inside = documents.filter(d => filing.of[d.id]?.folder === f.id)
      return { key: `folder-${f.id}`, name: f.name, also: 'תיקייה', note: docsText(inside.length), picture: <FolderArt pages={inside.map(d => d.thumbnail)} size={46} />, run: () => navigate(`/folder/${f.id}`) }
    })
    // One that was opened already is among the documents, with what was done to it
    const names = new Set(documents.map(d => d.name))
    const onDevice: Row[] = typed ? device.filter(f => !names.has(f.name) && matches(`${f.name} ${whereIs(f)}`, typed)).slice(0, 40).map(f => ({ key: f.id, name: f.name, note: `${whereIs(f)} · ${timeAgo(f.modified)}`, picture: <span className="th"><LookThumb f={f} /></span>, run: () => openFound(f) })) : []
    const all: Array<[string, Row[]]> = !typed
      ? [['מסמכים אחרונים', docs.slice(0, 4)], ['כלים', favouriteTools(uses).map(tool)]]
      : [
        ['במסמך הזה', matching(onPage, typed).slice(0, 4)],
        ['מסמכים', matching(docs, typed).slice(0, 6)],
        ['תיקיות', matching(folders, typed).slice(0, 3)],
        [DEVICE.title, matching(onDevice, typed).slice(0, 4)],
        ['כלים', matching(TOOLS.map(t => tool(t.id)), typed).slice(0, 5)],
        ['עוד', matching(actions, typed).slice(0, 4)],
        // Last, so that the name of a tool leads to the tool
        ['בתוך המסמך', inDocument ? [act('inside', `חיפוש ״${typed}״ בטקסט`, 'search', () => { ui.setSearchOpen(true); search(typed) })] : []],
      ]
    return all.filter(([, rows]) => rows.length)
  }, [documents, uses, typed, inDocument, filing, device]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = groups.flatMap(([, r]) => r), chosen = Math.min(at, rows.length - 1)
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }) }, [chosen])
  const run = (r: Row | undefined) => { if (r) { close(); r.run() } }

  return (
    <div className="finder">
      <label className="srch">
        <Icon name="search" />
        <input autoFocus value={query} placeholder="מסמך, כלי או פעולה" aria-label="חיפוש בכל מקום" role="combobox" aria-expanded aria-controls="found-all"
          aria-activedescendant={rows[chosen] ? `any-${rows[chosen].key}` : undefined} enterKeyHint="go"
          onChange={e => { setQuery(e.target.value); setAt(0) }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (rows.length) setAt((chosen + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length) }
            if (e.key === 'Enter') { e.preventDefault(); run(rows[chosen]) }
          }} />
      </label>
      <div className="all" id="found-all" role="listbox" aria-label="מה נמצא" ref={list}>
        {groups.map(([title, found]) => (
          <div key={title} role="group" aria-label={title}>
            <small>{title}</small>
            {found.map(r => (
              <button key={r.key} id={`any-${r.key}`} type="button" role="option" tabIndex={-1} aria-selected={r === rows[chosen]} onPointerMove={() => setAt(rows.indexOf(r))} onClick={() => run(r)}>
                {r.picture}<span className="grow"><b className="el">{r.name}</b>{r.note && <span className="m el">{r.note}</span>}</span>
              </button>
            ))}
          </div>
        ))}
        {!rows.length && <p className="m" style={{ padding: '22px 8px' }}>{typed ? 'אין דבר כזה כאן. אפשר לנסות מילה אחרת' : 'כותבים שם של מסמך או מה רוצים לעשות'}</p>}
      </div>
    </div>
  )
}
