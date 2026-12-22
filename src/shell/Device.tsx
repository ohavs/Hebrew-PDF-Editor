import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { askToSeeFiles, look, placeOf, useDevice, whereIs, wholeFile, type DeviceFile } from '../native/device'
import { isAndroid } from '../native/host'
import { lookAt, lookNow, type Look } from '../native/looks'
import { useDocuments } from '../hooks/useDocuments'
import { useIsMobile } from '../hooks/useIsMobile'
import { useUIStore, usePick } from '../store'
import { useLibrary } from '../store/library'
import { matches } from '../utils/match'
import { shareOrDownload } from '../utils/pdfExport'
import { Art } from '../ui/Art'
import { Icon, type IconName } from '../ui/Icon'
import { Sheet } from '../ui/Sheet'
import { timeAgo } from './Docs'
import { Marks } from './Filing'
import { Card, SelBar, useCards, useChoice, useMore, type Choice } from './Grid'
import { size } from './Result'
import { Frame, fileItem } from './Shell'

export const DEVICE = isAndroid
  ? { title: 'קבצים בטלפון', icon: 'phone' as const, short: 'בטלפון' }
  : { title: 'קבצים במחשב', icon: 'computer' as const, short: 'במחשב' }

const textOf = (f: DeviceFile) => `${f.name} ${f.folder} ${whereIs(f)}`
export const found = (files: DeviceFile[], q: string) => q.trim() ? files.filter(f => matches(textOf(f), q)) : files

/** The first page, drawn when it comes into view. */
export const LookThumb: React.FC<{ f: DeviceFile }> = ({ f }) => {
  const ref = useRef<HTMLSpanElement>(null)
  const [look, setLook] = useState<Look | undefined>(() => lookNow(f))
  useEffect(() => {
    const had = lookNow(f)
    setLook(had)
    if (had) return
    let going: AbortController | null = null, wait = 0
    const eye = new IntersectionObserver(([e]) => {
      clearTimeout(wait)
      going?.abort()
      // Not what only flies by
      if (e.isIntersecting) wait = window.setTimeout(() => {
        const mine = going = new AbortController()
        lookAt(f, mine.signal).then(l => { if (l && !mine.signal.aborted) { setLook(l); eye.disconnect() } }, console.warn)
      }, 90)
    }, { rootMargin: '120px' })
    eye.observe(ref.current!)
    return () => { eye.disconnect(); clearTimeout(wait); going?.abort() }
  }, [f])
  return <span className="pg" ref={ref}>{look?.src ? <img src={look.src} alt="" draggable={false} /> : <Icon name={look?.locked ? 'lock' : 'file'} size={18} />}</span>
}

const Note: React.FC<{ f: DeviceFile }> = ({ f }) => <>{f.modified ? `${timeAgo(f.modified)} · ` : ''}<bdi>{whereIs(f)}</bdi> · <bdi>{size(f.size)}</bdi>{f.away && ' · בענן'}</>

export function useDeviceActions() {
  const navigate = useNavigate()
  const { openBytes } = useDocuments()
  const addToast = useUIStore(s => s.addToast)
  const failed = (e: unknown) => { console.error(e); addToast('לא ניתן לקרוא את הקובץ', 'error') }
  return {
    open: (f: DeviceFile, e?: React.MouseEvent) => {
      const picture = e?.currentTarget.closest('[data-doc]')?.querySelector<HTMLElement>('.pg'), src = lookNow(f)?.src
      if (picture && src) useLibrary.getState().setHero({ src, from: picture.getBoundingClientRect() })
      openBytes(wholeFile(f), f.name)
    },
    print: (f: DeviceFile) => openBytes(wholeFile(f), f.name, '/print'),
    use: (f: DeviceFile, tool: string) => openBytes(wholeFile(f), f.name, null).then(ok => ok && navigate(`/tools/${tool}`)),
    share: async (f: DeviceFile) => {
      try { if (await shareOrDownload(new Uint8Array(await wholeFile(f)), f.name) === 'downloaded') addToast('הקובץ ירד', 'success') } catch (e) { failed(e) }
    },
    merge: async (files: DeviceFile[]) => {
      try {
        const all = await Promise.all(files.map(async f => new File([await wholeFile(f)], f.name, { type: 'application/pdf' })))
        const { setMergeItems, setMergePageOrder } = useUIStore.getState()
        setMergePageOrder([])
        setMergeItems(all.map(fileItem))
        navigate('/tools/merge')
      } catch (e) { failed(e) }
    },
  }
}

/** Looks again on the way in, and whenever the app comes back to the front. */
function useLooking() {
  useEffect(() => {
    look(true)
    const again = () => { if (document.visibilityState === 'visible') look(isAndroid) }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])
}

interface Kept { q?: string; place?: string | null }
/** What was searched here stays in the address, for whoever comes back from a file. */
export function useKept() {
  const location = useLocation(), navigate = useNavigate()
  const kept = (location.state ?? {}) as Kept
  return { kept, keep: (state: Kept) => navigate(location.pathname, { replace: true, state }) }
}

/** The list, and what stands in its place while there is none. `q` is what was searched. */
export const DeviceFiles: React.FC<{ q: string; cards?: boolean; choice?: Choice }> = ({ q, cards = false, choice }) => {
  useLooking()
  const phone = useIsMobile()
  const { files, state, allowed } = usePick(useDevice, 'files', 'state', 'allowed')
  const { kept, keep } = useKept()
  const [place, setPlace] = useState<string | null>(kept.place ?? null)
  const act = useDeviceActions()

  const places = useMemo(() => {
    const counts = new Map<string, number>()
    for (const f of files) { const p = placeOf(f); counts.set(p, (counts.get(p) ?? 0) + 1) }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, phone ? 5 : 8).map(([value, count]) => ({ value, label: <bdi>{value}</bdi>, count }))
  }, [files, phone])
  const at = places.some(p => p.value === place) ? place : null
  const list = useMemo(() => found(at === null ? files : files.filter(f => placeOf(f) === at), q), [files, at, q])
  const { some, end } = useMore(list, `device|${at}|${q}`)
  const open = (f: DeviceFile, e: React.MouseEvent) => { keep({ q, place: at }); act.open(f, e) }

  const [menu, setMenu] = useState<DeviceFile | null>(null), [shown, setShown] = useState<DeviceFile | null>(null)
  const item = (icon: IconName, label: string, run: () => void) => (
    <button type="button" onClick={() => { setMenu(null); run() }}><Icon name={icon} size={24} /><b>{label}</b></button>
  )

  if (allowed === false) return <Ask />
  if (!files.length) return state === 'new' || state === 'looking' ? <div className="empty" role="status"><Art name={DEVICE.icon} play /><b>מחפש קובצי PDF…</b></div>
    : <div className="empty"><Art name={DEVICE.icon} play />{state === 'failed'
      ? <><b>הרשימה לא נטענה</b><button type="button" className="pill" onClick={() => look(true)}>לנסות שוב</button></>
      : <><b>לא נמצאו קובצי PDF</b><span>כל קובץ PDF שיגיע {isAndroid ? 'לטלפון' : 'למחשב'} יופיע כאן.</span></>}</div>
  return (
    <>
      {places.length > 1 && <Marks label="איפה" value={at} options={places} onChange={setPlace} />}
      <div className="m found-count" role="status">{state === 'looking' ? `${list.length.toLocaleString('he')} קבצים, ועוד מחפש…` : list.length === 1 ? 'קובץ אחד' : `${list.length.toLocaleString('he')} קבצים`}</div>
      {!list.length ? <div className="empty"><b>אין כאן קובץ בשם הזה</b></div>
        : phone ? (
          <div className="stack rise">
            {some.map((f, i) => (
              <div key={f.id} className="f" data-doc={f.id} style={{ '--i': i } as React.CSSProperties}>
                <button type="button" className="row grow" onClick={e => open(f, e)}>
                  <span className="th"><LookThumb f={f} /></span>
                  <span className="grow"><b className="el">{f.name}</b><span className="m el"><Note f={f} /></span></span>
                </button>
                <button type="button" className="ib" aria-label={`עוד על ${f.name}`} onClick={() => { setShown(f); setMenu(f) }}><Icon name="more" /></button>
              </div>
            ))}
          </div>
        ) : (
          <div className={`docs rise ${cards ? '' : 'list'}`}>
            {some.map((f, i) => (
              <Card key={f.id} id={f.id} name={f.name} i={i} note={<Note f={f} />} picture={<LookThumb f={f} />}
                chosen={choice?.chosen.includes(f.id)} onPick={choice && (() => choice.pick(f.id))} onOpen={e => open(f, e)} />
            ))}
          </div>
        )}
      {end}
      <Sheet open={!!menu} onClose={() => setMenu(null)} label={shown?.name ?? ''}>
        {shown && <>
          <h2 className="el">{shown.name}</h2>
          <span className="m"><bdi>{shown.folder ? shown.folder.split('/').join(' › ') : whereIs(shown)}</bdi></span>
          <div className="menu">
            {item('share', 'שיתוף', () => act.share(shown))}
            {item('print', 'הדפסה', () => act.print(shown))}
            {item('pages', 'ארגון דפים', () => { keep({ q, place: at }); act.use(shown, 'organize') })}
          </div>
        </>}
      </Sheet>
    </>
  )
}

/** Android lets an app see files only after the person turns it on, on a screen of the system. */
const Ask: React.FC = () => (
  <div className="empty">
    <Art name="phone" play />
    <b>כל קובצי ה-PDF שבטלפון, ברשימה אחת</b>
    <span>כדי למצוא אותם צריך לאשר גישה לקבצים. במסך שייפתח מפעילים את המתג וחוזרים לכאן. הקבצים לא נשלחים לשום מקום.</span>
    <button type="button" className="pill dark-pill" style={{ minHeight: 52, marginTop: 8 }}
      onClick={() => askToSeeFiles().then(() => look(true)).catch(e => { console.error(e); useUIStore.getState().addToast('לא ניתן לפתוח את הגדרות המערכת', 'error') })}>לאישור הגישה</button>
  </div>
)

/** The same on a PC, on a page of its own. */
export const DevicePage: React.FC<{ path: string }> = ({ path }) => {
  const query = useLibrary(s => s.query)
  const files = useDevice(s => s.files)
  const { cards, switcher } = useCards(), choice = useChoice()
  const act = useDeviceActions()
  const picked = choice.chosen.flatMap(id => files.find(f => f.id === id) ?? []), one = picked.length === 1
  return (
    <>
      <Frame path={path}>
        <div className="row" style={{ marginBottom: 14 }}><h1 className="grow">{DEVICE.title}</h1>{switcher}</div>
        <DeviceFiles q={query} cards={cards} choice={choice} />
      </Frame>
      <SelBar count={picked.length} words={['קובץ אחד נבחר', 'קבצים נבחרו']} onClear={choice.clear}>
        <button type="button" className="pill mint" disabled={picked.length < 2} onClick={() => act.merge(picked)}><Icon name="merge" />מיזוג</button>
        {one && <button type="button" className="pill" onClick={() => act.share(picked[0])}><Icon name="share" />שיתוף</button>}
        {one && <button type="button" className="pill" onClick={() => act.print(picked[0])}><Icon name="print" />הדפסה</button>}
      </SelBar>
    </>
  )
}

/** The files that answer a search on the home page of a PC, after the documents that do. */
export const DeviceHits: React.FC<{ q: string; cards: boolean }> = ({ q, cards }) => {
  useEffect(() => { look() }, [])
  const files = useDevice(s => s.files), navigate = useNavigate(), act = useDeviceActions()
  const hits = found(files, q)
  if (!hits.length) return null
  return (
    <>
      <h2>{DEVICE.short}</h2>
      <div className={`docs rise ${cards ? '' : 'list'}`}>
        {hits.slice(0, 8).map((f, i) => (
          <Card key={f.id} id={f.id} name={f.name} i={i} note={<Note f={f} />} picture={<LookThumb f={f} />} onOpen={e => act.open(f, e)} />
        ))}
      </div>
      {hits.length > 8 && <button type="button" className="pill" style={{ marginTop: 14 }} onClick={() => navigate('/device')}>כל {hits.length.toLocaleString('he')} הקבצים {DEVICE.short}</button>}
    </>
  )
}
