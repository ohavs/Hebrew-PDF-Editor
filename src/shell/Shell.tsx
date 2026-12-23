import { openFinder } from './Finder'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, type Location } from 'react-router-dom'
import { AnimatePresence, useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { useUIStore, usePDFStore, usePick } from '../store'
import { useLibrary } from '../store/library'
import { useDocuments } from '../hooks/useDocuments'
import { pickFor } from '../native/original'
import { useIsMobile } from '../hooks/useIsMobile'
import { Icon, type IconName } from '../ui/Icon'
import { Art } from '../ui/Art'
import { Tile } from '../ui/controls'
import { InstallButton } from '../components/ui/InstallButton'
import { OWN_FILES, toolById, type ToolId } from '../tools/catalog'
import { Bin } from './Bin'
import { HomePage } from './Home'
import { FilesPage } from './Files'
import { FilingSheet, FolderPage } from './Filing'
import { ToolsPage } from './Tools'
import { ToolPage } from './ToolPage'
import { SettingsPage } from './Settings'

const Logo = () => (
  <div className="logo">
    <span>PD<b>F</b>resh</span>
    <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" />
  </div>
)

/** Old converter addresses still work. */
const toolIn = (path: string) => /^\/(?:tools|convert)\/([\w-]+)/.exec(path)?.[1]

/** The one hidden picker behind every "open a file" button. */
let picker: HTMLInputElement | null = null
export const pickFile = () => { if (picker) pickFor(picker) }

/** Files dropped or picked anywhere: one opens, several are merged. */
function useIncoming(path: string) {
  const navigate = useNavigate()
  const { openFile } = useDocuments()
  return (files: File[]) => {
    const pdfs = files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name))
    if (!pdfs.length) return
    const tool = toolById(toolIn(path) ?? '')
    if (tool?.id === 'batch') {
      const { batch, setBatch } = useUIStore.getState()
      setBatch({ files: [...batch.files, ...pdfs] })
    } else if (pdfs.length > 1 || tool?.id === 'merge') {
      const { mergeItems, setMergeItems } = useUIStore.getState()
      setMergeItems([...mergeItems, ...pdfs.map(fileItem)])
      if (tool?.id !== 'merge') navigate('/tools/merge')
    } else openFile(pdfs[0], tool && !OWN_FILES.includes(tool.id) ? null : '/editor')
  }
}
export const fileItem = (file: File) =>
  ({ id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`, kind: 'file' as const, file })

export const Shell: React.FC<{ location: Location }> = ({ location }) => {
  const phone = useIsMobile()
  const path = location.pathname
  const incoming = useIncoming(path)
  const here = useIsPresent()

  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); useUIStore.getState().setShowDropOverlay(true) } },
    onDragLeave: (e: React.DragEvent) => { if (!e.relatedTarget) useUIStore.getState().setShowDropOverlay(false) },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); useUIStore.getState().setShowDropOverlay(false); incoming([...e.dataTransfer.files]) },
  }

  return (
    <div className="shell" {...drop}>
      {!phone && <Side path={path} />}
      <div className="pane" style={phone ? undefined : { display: 'flex', flexDirection: 'column' }}>
        {!phone && <Top path={path} />}
        <div style={phone ? { position: 'absolute', inset: 0 } : { position: 'relative', flex: 1, minHeight: 0 }}>
          <AnimatePresence initial={false}>
            <m.div key={path} className="view" exit={{ opacity: 0, transition: { duration: 0.11 } }}>
              <Page path={path} phone={phone} />
            </m.div>
          </AnimatePresence>
        </div>
      </div>
      {phone && <Nav path={path} />}
      {here && <DropCover />}
      <FilingSheet />
      <input ref={el => { if (el) picker = el }} type="file" accept=".pdf,application/pdf" hidden
        onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; incoming(files) }} />
    </div>
  )
}

const Nav: React.FC<{ path: string }> = ({ path }) => {
  const navigate = useNavigate()
  const at = path === '/' ? '/' : ['/files', '/starred', '/bin'].includes(path) || path.startsWith('/folder/') ? '/files' : path.startsWith('/settings') ? '/settings' : '/tools'
  const items: Array<[string, string, IconName]> = [['/', 'בית', 'home'], ['/files', 'קבצים', 'open'], ['/tools', 'כלים', 'tools'], ['/settings', 'הגדרות', 'gear']]
  return (
    <nav className="nav" aria-label="ניווט">
      {items.map(([to, label, icon]) => (
        <button key={to} type="button" aria-current={at === to ? 'page' : undefined} onClick={() => { if (path !== to) navigate(to) }}>
          <span>{at === to && <Tile group="nav" />}<Icon name={icon} /></span>{label}
        </button>
      ))}
    </nav>
  )
}

/** The most used first: a lower window shows fewer, and the rest are in "all the tools". */
const MAIN: ToolId[] = ['merge', 'organize', 'sign', 'split', 'compress', 'unlock', 'to-word', 'from-image', 'watermark', 'page-numbers', 'to-image', 'compare']
const roomFor = () => Math.max(3, Math.min(MAIN.length, Math.floor((window.innerHeight - 500) / 47)))
function useRoom() {
  const [n, setN] = useState(roomFor)
  useEffect(() => { const on = () => setN(roomFor()); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on) }, [])
  return n
}

const Side: React.FC<{ path: string }> = ({ path }) => {
  const navigate = useNavigate()
  const { darkMode, toggleDarkMode } = usePick(useUIStore, 'darkMode', 'toggleDarkMode')
  const at = toolIn(path)
  const main = MAIN.slice(0, useRoom())
  const now = at ? ((main as string[]).includes(at) ? `/tools/${at}` : '/tools') : path.startsWith('/folder/') ? '/' : path
  const item = (to: string, label: string, icon: IconName) => (
    <button key={to} type="button" className="n" aria-current={now === to ? 'page' : undefined} onClick={() => { if (path !== to) navigate(to) }}>
      {now === to && <Tile group="side" />}<Icon name={icon} />{label}
    </button>
  )
  return (
    <nav className="side" aria-label="תפריט">
      <Logo />
      {item('/', 'המסמכים שלי', 'home')}
      {item('/starred', 'מועדפים', 'star')}
      <small>כלים</small>
      {main.map(id => { const t = toolById(id)!; return item(`/tools/${id}`, t.label, t.icon) })}
      {item('/tools', 'כל הכלים', 'tools')}
      <span className="grow" />
      {item('/bin', 'סל המחזור', 'trash')}
      {item('/settings', 'הגדרות', 'gear')}
      <button type="button" className="n" onClick={toggleDarkMode}><Icon name={darkMode ? 'sun' : 'moon'} />{darkMode ? 'מצב בהיר' : 'מצב כהה'}</button>
      <InstallButton className="n" />
    </nav>
  )
}

const Top: React.FC<{ path: string }> = ({ path }) => {
  const navigate = useNavigate()
  const { query, setQuery } = useLibrary()
  return (
    <header className="top">
      <label className="srch">
        <Icon name="search" />
        <input value={query} placeholder="חיפוש במסמכים ובכלים" aria-label="חיפוש במסמכים ובכלים"
          onChange={e => { setQuery(e.target.value); if (!/^\/($|starred$|folder\/)/.test(path)) navigate('/') }} />
        {query && <button type="button" aria-label="ניקוי החיפוש" onClick={() => setQuery('')}><Icon name="x" size={18} /></button>}
      </label>
      <span className="grow" />
      <button type="button" className="pill" onClick={() => navigate('/create')}><Icon name="plus" />מסמך חדש</button>
      <button type="button" className="pill dark-pill" onClick={pickFile}><Icon name="open" />פתיחת קובץ</button>
    </header>
  )
}

/** Header (on a phone) and a scrolling body that remembers where it was. */
const scrolled = new Map<string, number>()
export const Frame: React.FC<{ path: string; back?: string; children: React.ReactNode }> = ({ path, back, children }) => {
  const phone = useIsMobile()
  const navigate = useNavigate()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { ref.current!.scrollTop = scrolled.get(path) ?? 0 }, [path])
  return (
    <>
      {phone && (
        <header className="ph">
          {back && <button type="button" className="ib" aria-label="חזרה" onClick={() => navigate(back)}><Icon name="back" /></button>}
          <Logo />
          <span className="grow" />
          <InstallButton quiet className="pill" />
          <button type="button" className="ib" aria-label="חיפוש" onClick={openFinder}><Icon name="search" /></button>
        </header>
      )}
      <div className="scr" ref={ref} onScroll={e => scrolled.set(path, e.currentTarget.scrollTop)}>
        <div className="body rise">{children}</div>
      </div>
    </>
  )
}

const Page: React.FC<{ path: string; phone: boolean }> = ({ path, phone }) => {
  const tool = toolById(toolIn(path) ?? '')
  if (tool) return <ToolPage tool={tool} path={path} />
  if (path.startsWith('/tools') || path.startsWith('/convert')) return <ToolsPage path={path} />
  if (path === '/settings') return <SettingsPage path={path} />
  if (phone && ['/files', '/starred', '/bin'].includes(path)) return <FilesPage path={path} />
  if (path.startsWith('/folder/')) return <FolderPage path={path} />
  if (path === '/bin') return <Frame path={path}><h1 style={{ marginBottom: 16 }}>סל המחזור</h1><Bin /></Frame>
  return <HomePage path={path} starred={path === '/starred'} />
}

/** "Drop it here", over everything, while a file is dragged over the window. */
const DropCover: React.FC = () => {
  const over = useUIStore(s => s.showDropOverlay)
  return (
    <AnimatePresence>
      {over && (
        <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
          style={{ position: 'absolute', inset: 0, zIndex: 50, pointerEvents: 'none', display: 'grid', placeItems: 'center', background: '#0006' }}>
          <div className="drop over" style={{ width: 'auto', padding: '30px 60px' }}><Art name="open" play /><b>שחרר כאן</b></div>
        </m.div>
      )}
    </AnimatePresence>
  )
}

/** Shows how far a file has loaded, on pages that load one in place. */
export const Loading: React.FC = () => {
  const progress = usePDFStore(s => s.loadingProgress)
  return <div className="empty" role="status"><b>פותח את הקובץ…</b><span className="m">{Math.round(progress)}%</span></div>
}
