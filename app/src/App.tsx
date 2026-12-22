import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ask, open, save } from '@tauri-apps/plugin-dialog'
import { engine, errorCode, errorText, type Doc, type InkStyle, type Point, type SearchHit } from './engine'
import { Page } from './Page'
import { perf } from './perf'
import { hasPoints } from './TextEditor'

export type Tool = 'hand' | 'text' | 'pen' | 'highlighter'

const GAP = 14
const PEN: InkStyle = { color: [20, 60, 200], width: 2.2, opacity: 1, multiply: false }
const HIGHLIGHTER: InkStyle = { color: [255, 226, 60], width: 16, opacity: 1, multiply: true }
const TOOLS: { id: Tool; label: string }[] = [
  { id: 'hand', label: 'גלילה' },
  { id: 'text', label: 'טקסט' },
  { id: 'pen', label: 'עט' },
  { id: 'highlighter', label: 'מדגיש' },
]
const NO_HITS: never[] = []

export function App() {
  const [doc, setDoc] = useState<Doc | null>(null)
  const [tool, setTool] = useState<Tool>('hand')
  const [zoom, setZoom] = useState(1)
  const [revisions, setRevisions] = useState<Record<number, number>>({})
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [locked, setLocked] = useState<{ path: string; wrong: boolean } | null>(null)
  const [report, setReport] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [hit, setHit] = useState(0)
  const [view, setView] = useState({ top: 0, height: 800 })
  const scroller = useRef<HTMLDivElement>(null)
  /** Until the zoom is changed by hand, pages follow the window's width. */
  const fitted = useRef(true)

  const say = useCallback((text: string) => setNotice(text), [])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(t)
  }, [notice])

  const fit = useCallback((d: Doc) => {
    const el = scroller.current
    const widest = Math.max(...d.pages.map(p => p.width))
    return el ? Math.min((el.clientWidth - 24) / widest, 1.6) : 1
  }, [])

  const show = useCallback((next: Doc) => {
    setDoc(old => {
      if (old) void engine.close(old.id)
      return next
    })
    setRevisions({})
    setDirty(false)
    setHits(null)
    setQuery('')
    setLocked(null)
    setTool('hand')
    fitted.current = true
    setZoom(fit(next))
    scroller.current?.scrollTo(0, 0)
  }, [fit])

  const openPath = useCallback(async (path: string, password?: string) => {
    setBusy('פותח…')
    try {
      show(await engine.open(path, password))
    } catch (e) {
      if (errorCode(e) === 'password') setLocked({ path, wrong: password !== undefined })
      else say(errorText(e))
    } finally { setBusy('') }
  }, [show, say])

  useEffect(() => {
    engine.startup().then(s => {
      perf.readyMs = s.readyMs
      perf.platform = s.platform
      if (s.file) void openPath(s.file)
    }).catch(e => say(errorText(e)))
  }, [openPath, say])

  const mayLeave = async () =>
    !dirty || ask('יש שינויים שלא נשמרו. להמשיך בלי לשמור?', { title: 'שינויים שלא נשמרו', kind: 'warning' })

  const choose = async () => {
    if (!(await mayLeave())) return
    const path = await open({ multiple: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (path) await openPath(path)
  }

  const make = async (label: string, build: () => Promise<Doc>) => {
    if (!(await mayLeave())) return
    setBusy(label)
    try { show(await build()) } catch (e) { say(errorText(e)) } finally { setBusy('') }
  }

  const saveAs = async () => {
    if (!doc) return
    const path = await save({
      defaultPath: doc.name.replace(/\.pdf$/i, '') + (dirty ? '-ערוך.pdf' : '.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    if (!path) return
    setBusy('שומר…')
    try {
      await engine.save(doc.id, path)
      setDirty(false)
      say('הקובץ נשמר')
    } catch (e) { say(errorText(e)) } finally { setBusy('') }
  }

  const edited = useCallback((page: number) => {
    setRevisions(r => ({ ...r, [page]: (r[page] ?? 0) + 1 }))
    setDirty(true)
  }, [])

  const ink = tool === 'highlighter' ? HIGHLIGHTER : PEN
  const id = doc?.id
  const onInk = useCallback(async (page: number, points: Point[]) => {
    if (id === undefined) return
    try { await engine.addInk(id, page, points, ink) } catch (e) { say(errorText(e)); throw e }
    edited(page)
  }, [id, ink, edited, say])
  const onText = useCallback(async (page: number, x: number, y: number, width: number, text: string) => {
    if (id === undefined) return
    try {
      const missing = await engine.addText(id, page, {
        x, y, width, text, style: { family: hasPoints(text) ? 'notoSansHebrew' : 'heebo', size: 16, bold: false, color: [0, 0, 0], lineHeight: 1.4 },
      })
      if (missing.length) say(`הגופן לא מכיר את התווים: ${missing.join(' ')}`)
    } catch (e) { say(errorText(e)); throw e }
    edited(page)
  }, [id, edited, say])

  // Where every page sits, so only the ones near the screen need to exist
  const { tops, total, widest } = useMemo(() => {
    let y = GAP
    const tops = (doc?.pages ?? []).map(p => {
      const top = y
      y += p.height * zoom + GAP
      return top
    })
    return { tops, total: y, widest: Math.max(0, ...(doc?.pages ?? []).map(p => p.width * zoom)) }
  }, [doc, zoom])

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const read = () => setView({ top: el.scrollTop, height: el.clientHeight })
    read()
    el.addEventListener('scroll', read, { passive: true })
    const resized = new ResizeObserver(read)
    resized.observe(el)
    return () => { el.removeEventListener('scroll', read); resized.disconnect() }
  }, [])

  const pageAt = (y: number) => {
    let low = 0
    let high = tops.length - 1
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (tops[mid]! <= y) low = mid
      else high = mid - 1
    }
    return Math.max(0, low)
  }
  const current = pageAt(view.top + view.height / 2)
  const first = pageAt(view.top - view.height * 0.75)
  const last = pageAt(view.top + view.height * 1.75)

  const changeZoom = useCallback((factor: number, toFit = false) => {
    const el = scroller.current
    if (!el) return
    fitted.current = toFit
    const next = Math.min(4, Math.max(0.2, zoom * factor))
    const middle = (el.scrollTop + el.clientHeight / 2) / zoom
    setZoom(next)
    requestAnimationFrame(() => { el.scrollTop = middle * next - el.clientHeight / 2 })
  }, [zoom])
  useEffect(() => {
    const el = scroller.current
    if (!el || !doc) return
    let width = el.clientWidth
    const resized = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      if (fitted.current) changeZoom(fit(doc) / zoom, true)
    })
    resized.observe(el)
    return () => resized.disconnect()
  }, [doc, zoom, fit, changeZoom])
  useEffect(() => {
    const el = scroller.current
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      changeZoom(e.deltaY < 0 ? 1.1 : 1 / 1.1)
    }
    el?.addEventListener('wheel', wheel, { passive: false })
    return () => el?.removeEventListener('wheel', wheel)
  }, [changeZoom])

  const goTo = (list: SearchHit[], i: number) => {
    const target = list[i]
    if (!target) return
    setHit(i)
    const y = tops[target.page]! + (target.rects[0]?.y ?? 0) * zoom
    scroller.current?.scrollTo({ top: y - view.height / 3 })
  }
  const find = async () => {
    if (!doc || !query.trim()) return setHits(null)
    if (hits) return goTo(hits, (hit + 1) % (hits.length || 1))
    try {
      const found = await engine.search(doc.id, query)
      setHits(found)
      goTo(found, 0)
    } catch (e) { say(errorText(e)) }
  }

  const hitsByPage = useMemo(() => {
    const map = new Map<number, { rect: SearchHit['rects'][number]; current: boolean }[]>()
    hits?.forEach((h, i) => {
      const list = map.get(h.page) ?? []
      for (const rect of h.rects) list.push({ rect, current: i === hit })
      map.set(h.page, list)
    })
    return map
  }, [hits, hit])

  const measure = async () => {
    if (!doc || doc.pages.length < 100) {
      await make('יוצר מסמך של 500 דפים…', () => engine.sample(500))
      await new Promise(r => setTimeout(r, 1200))
    }
    if (scroller.current) await perf.scroll(scroller.current)
    setReport(perf.report())
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      if (e.code === 'KeyO') { e.preventDefault(); void choose() }
      if (e.code === 'KeyS') { e.preventDefault(); void saveAs() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  return (
    <div className="app">
      <header>
        <button onClick={choose}>פתח</button>
        <button onClick={saveAs} disabled={!doc}>שמור</button>
        <span className="name" title={doc?.name}><bdi>{doc?.name ?? 'עורך PDF עברי'}</bdi>{dirty && ' •'}</span>
        <button onClick={() => { void measure() }}>בדיקת מהירות</button>
      </header>

      {doc && (
        <form className="search" onSubmit={e => { e.preventDefault(); void find() }}>
          <input type="search" placeholder="חיפוש במסמך" aria-label="חיפוש במסמך" value={query}
            onChange={e => { setQuery(e.target.value); setHits(null) }} />
          <button type="submit">{hits ? 'הבא' : 'חפש'}</button>
          {hits && <span role="status">{hits.length ? `${hit + 1} מתוך ${hits.length}` : 'לא נמצא'}</span>}
        </form>
      )}

      <main ref={scroller} data-tool={tool}>
        {doc ? (
          <div className="pages" style={{ height: total, minWidth: widest + 24 }}>
            {doc.pages.slice(first, last + 1).map((size, i) => {
              const index = first + i
              return (
                <Page key={`${doc.id}-${index}`} doc={doc.id} index={index} size={size} top={tops[index]!} zoom={zoom}
                  revision={revisions[index] ?? 0} tool={tool} ink={ink} textSize={16}
                  hits={hitsByPage.get(index) ?? NO_HITS} onInk={onInk} onText={onText} />
              )
            })}
          </div>
        ) : (
          <div className="welcome">
            <h1>עורך PDF עברי</h1>
            <p>גרסת ניסיון ראשונה, לבדיקת מהירות, ציור ועברית.</p>
            <button className="primary" onClick={choose}>פתח קובץ PDF</button>
            <button onClick={() => make('יוצר…', engine.create)}>מסמך חדש</button>
            <button onClick={() => make('יוצר מסמך של 500 דפים…', () => engine.sample(500))}>מסמך בדיקה, 500 דפים</button>
          </div>
        )}
      </main>

      {doc && (
        <footer>
          <div className="tools" role="toolbar" aria-label="כלים">
            {TOOLS.map(t => (
              <button key={t.id} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>{t.label}</button>
            ))}
          </div>
          <div className="zoom">
            <button aria-label="הקטן" onClick={() => changeZoom(1 / 1.2)}>−</button>
            <button aria-label="התאם לרוחב" onClick={() => changeZoom(fit(doc) / zoom, true)}>{Math.round(zoom * 100)}%</button>
            <button aria-label="הגדל" onClick={() => changeZoom(1.2)}>+</button>
          </div>
          <span className="count">{current + 1} / {doc.pages.length}</span>
        </footer>
      )}

      {busy && <div className="toast" role="status">{busy}</div>}
      {!busy && notice && <div className="toast" role="alert">{notice}</div>}
      {locked && (
        <div className="veil">
          <form className="dialog" onSubmit={e => {
            e.preventDefault()
            void openPath(locked.path, String(new FormData(e.currentTarget).get('password') ?? ''))
          }}>
            <h2>הקובץ נעול</h2>
            <p>{locked.wrong ? 'הסיסמה שגויה. אפשר לנסות שוב.' : 'יש להזין סיסמה כדי לפתוח אותו.'}</p>
            <input name="password" type="password" aria-label="סיסמה" autoFocus dir="ltr" />
            <div className="row">
              <button className="primary" type="submit">פתח</button>
              <button type="button" onClick={() => setLocked(null)}>ביטול</button>
            </div>
          </form>
        </div>
      )}
      {report !== null && (
        <div className="veil">
          <div className="dialog" role="dialog" aria-label="תוצאות">
            <h2>תוצאות</h2>
            <pre>{report}</pre>
            <div className="row">
              <button className="primary" onClick={() => {
                navigator.clipboard.writeText(report).then(() => say('הועתק'), () => say('ההעתקה נכשלה. אפשר לצלם מסך'))
              }}>העתק</button>
              <button onClick={() => setReport(null)}>סגור</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
