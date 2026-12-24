import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as m from 'motion/react-m'
import { useUIStore } from '../store'
import { onSystemBack } from '../native/back'
import { isAndroid } from '../native/host'
import { Icon } from '../ui/Icon'
import { tap, touch } from '../ui/motion'
import type { Quad } from './fit'
import { addPhoto, usePages } from './pages'
import { closeEyes, lookFor, openEyes } from './scanner'
import { Watch, type Say } from './watch'
import { PickPhotos } from './PickPhotos'

const AUTO = 'scan-auto'
/** The longer side of a photograph that is asked for: beyond it a file only grows */
const MOST = 4200
const SAYS: Record<Say, string> = {
  none: 'מכוונים את המצלמה אל הדף', cut: 'להתרחק קצת, שכל הדף ייכנס', far: 'להתקרב קצת', move: 'להחזיק יציב', hold: 'לא לזוז…', next: 'אפשר לעבור לדף הבא', ready: 'לוחצים כדי לצלם',
}

const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('too slow')), ms))])
/** A full photograph where the device gives one, and otherwise what the camera shows now. */
async function takePhoto(video: HTMLVideoElement, track: MediaStreamTrack): Promise<Blob> {
  const Capture = (window as any).ImageCapture
  if (Capture) try {
    const camera = new Capture(track), can = await within(camera.getPhotoCapabilities(), 1500).catch(() => null) as any
    const w = can?.imageWidth?.max, h = can?.imageHeight?.max, k = Math.min(1, MOST / Math.max(w, h))
    const size = w && h ? { imageWidth: Math.round(w * k), imageHeight: Math.round(h * k) } : undefined
    // Some cameras refuse to be told a size, and give a full photograph when they are not
    const photo: Blob = await within(camera.takePhoto(size).catch((e: Error) => { if (!size) throw e; console.warn('takePhoto', e); return camera.takePhoto() }), 6000)
    if (photo.size) return photo
  } catch (e) { console.warn('takePhoto', e) }
  const c = new OffscreenCanvas(video.videoWidth, video.videoHeight)
  c.getContext('2d')!.drawImage(video, 0, 0)
  return c.convertToBlob({ type: 'image/jpeg', quality: .95 })
}

/** The camera, over the whole screen. It draws where it sees the page, and takes the picture by itself once it is still. */
export const Camera: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const video = useRef<HTMLVideoElement>(null), outline = useRef<SVGPolygonElement>(null), flash = useRef<HTMLDivElement>(null), ring = useRef<SVGCircleElement>(null)
  const shots = usePages(s => s.shots)
  const [track, setTrack] = useState<MediaStreamTrack | null>(null), [size, setSize] = useState<[number, number]>([3, 4])
  const [error, setError] = useState<'' | 'denied' | 'none'>(''), [say, setSay] = useState<Say>('none')
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO) !== 'no')
  const [light, setLight] = useState<boolean | null>(null)
  /** Photographs that were taken and are not in the list yet */
  const [coming, setComing] = useState(0)
  const watch = useRef(new Watch()), busy = useRef(false), wants = useRef(auto)
  wants.current = auto

  useEffect(() => onSystemBack(onClose), [onClose])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])

  useEffect(() => {
    let stream: MediaStream | null = null, live = true, awake: { release: () => Promise<void> } | undefined
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setError('none'); return }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
      } catch (e: any) { console.warn(e); if (live) setError(e?.name === 'NotAllowedError' ? 'denied' : 'none'); return }
      if (!live) { stream.getTracks().forEach(t => t.stop()); return }
      const t = stream.getVideoTracks()[0], can = t.getCapabilities?.() as any
      if (can?.focusMode?.includes('continuous')) t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as any] }).catch(() => {})
      if (can?.torch) setLight(false)
      setError('')
      setTrack(t)
      video.current!.srcObject = stream
      video.current!.play().catch(() => {})
      awake = await (navigator as any).wakeLock?.request('screen').catch(() => undefined)
      if (!live) awake?.release().catch(() => {})
    }
    start()
    // The system takes the camera away while another app is in front
    const again = () => { if (document.visibilityState === 'visible' && stream && stream.getVideoTracks()[0]?.readyState === 'ended') start() }
    document.addEventListener('visibilitychange', again)
    return () => { live = false; document.removeEventListener('visibilitychange', again); stream?.getTracks().forEach(t => t.stop()); awake?.release().catch(() => {}) }
  }, [])

  const shoot = async () => {
    const v = video.current
    if (!v || !track || busy.current || !v.videoWidth) return
    busy.current = true
    const seen = watch.current.quad, shape = v.videoWidth / v.videoHeight
    watch.current.taken()
    flash.current?.animate([{ opacity: .9 }, { opacity: 0 }], { duration: 320, easing: 'ease-out' })
    tap(18)
    setComing(n => n + 1)
    try {
      const photo = await takePhoto(v, track)
      busy.current = false
      // What was seen a moment ago serves only a photograph of the same shape
      const b = await createImageBitmap(photo), same = Math.abs(b.width / b.height / shape - 1) < .02
      b.close()
      if (await addPhoto(photo, same ? seen : null) === null) throw new Error('not read')
    } catch (e) { console.error(e); useUIStore.getState().addToast('הצילום לא הצליח, אפשר לנסות שוב', 'error') }
    finally { busy.current = false; setComing(n => n - 1) }
  }
  const go = useRef(shoot)
  go.current = shoot

  // Looks again as soon as the last answer has come; the outline glides between the answers
  useEffect(() => {
    if (!track) return
    openEyes()
    let live = true, drawn: Quad | null = null, frame = 0, last = performance.now()
    const look = async () => {
      while (live) {
        const v = video.current
        if (!v?.videoWidth || v.paused || document.hidden) { await new Promise(r => setTimeout(r, 120)); continue }
        setSize(s => s[0] === v.videoWidth && s[1] === v.videoHeight ? s : [v.videoWidth, v.videoHeight])
        try {
          const small = await createImageBitmap(v, { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'medium' })
          const { found } = await lookFor(small, v.videoWidth / v.videoHeight)
          if (!live) return
          const now = watch.current.see(found, performance.now(), wants.current)
          setSay(now.say)
          if (now.shoot && !busy.current) go.current()
        } catch (e) { console.warn(e); await new Promise(r => setTimeout(r, 400)) }
        await new Promise(r => setTimeout(r, 15))
      }
    }
    const draw = (now: number) => {
      const w = watch.current, k = 1 - Math.exp(-(now - last) / 70)
      last = now
      const to = w.quad
      if (to) drawn = drawn ? drawn.map((p, i) => ({ x: p.x + (to[i].x - p.x) * k, y: p.y + (to[i].y - p.y) * k })) as Quad : to
      else drawn = null
      const el = outline.current
      if (el) { el.style.opacity = to ? '1' : '0'; if (drawn) el.setAttribute('points', drawn.map(p => `${p.x * 1000},${p.y * 1000}`).join(' ')) }
      ring.current?.setAttribute('stroke-dashoffset', String(1 - (wants.current ? w.still(now) : 0)))
      frame = requestAnimationFrame(draw)
    }
    look()
    frame = requestAnimationFrame(draw)
    return () => { live = false; cancelAnimationFrame(frame); closeEyes() }
  }, [track])

  const torch = () => { const on = !light; track?.applyConstraints({ advanced: [{ torch: on } as any] }).then(() => setLight(on), () => setLight(null)) }
  const last = shots.at(-1), count = shots.length + coming
  return createPortal(
    <m.div className="cam no-print" role="dialog" aria-modal="true" aria-label="סריקה במצלמה" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .18 }}>
      <header>
        <button type="button" className="ib" aria-label="סגירת המצלמה" onClick={onClose}><Icon name="x" /></button>
        <span className="grow" />
        {!error && <button type="button" className="pill" aria-pressed={auto} onClick={() => { setAuto(!auto); localStorage.setItem(AUTO, auto ? 'no' : 'yes') }}>{auto ? 'צילום אוטומטי' : 'צילום ידני'}</button>}
        {light !== null && <button type="button" className={`ib ${light ? 'on' : ''}`} aria-label="פנס" aria-pressed={light} onClick={torch}><Icon name="bolt" /></button>}
      </header>
      <div className="cam-room">
        {error ? (
          <div className="empty">
            <b>{error === 'denied' ? 'אין לאפליקציה גישה למצלמה' : 'לא נמצאה כאן מצלמה'}</b>
            <span>{error === 'denied' && isAndroid ? 'בהגדרות הטלפון: אפליקציות, PDFresh, הרשאות, מצלמה.' : 'אפשר לבחור תמונה של המסמך, והיא תיושר ותנוקה באותה צורה.'}</span>
            <PickPhotos className="pill" onDone={onClose}>בחירת תמונות</PickPhotos>
          </div>
        ) : (
          <div className="cam-view" style={{ '--wide': size[0], '--high': size[1] } as React.CSSProperties}>
            <video ref={video} playsInline muted autoPlay />
            <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><polygon ref={outline} style={{ opacity: 0 }} /></svg>
            <div ref={flash} className="cam-flash" />
          </div>
        )}
      </div>
      {!error && <footer>
        <p role="status">{SAYS[!auto && say !== 'none' && say !== 'cut' && say !== 'far' ? 'ready' : say]}</p>
        <div className="row">
          <span className="grow"><PickPhotos className="ib" label="תמונות מהמכשיר" onDone={onClose}><Icon name="image" size={26} /></PickPhotos></span>
          <button type="button" className="shutter" aria-label="צילום" disabled={!track} onClick={shoot}>
            <svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="38" /><circle ref={ring} cx="42" cy="42" r="38" pathLength="1" strokeDasharray="1" strokeDashoffset="1" /></svg>
          </button>
          <span className="grow" style={{ display: 'grid', justifyItems: 'end' }}>
            {count > 0 && <button type="button" className="cam-done" aria-label={`סיום, ${count === 1 ? 'דף אחד' : `${count} דפים`}`} onClick={onClose}>
              <m.span key={last?.id ?? 0} className="cam-last" initial={{ scale: 1.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={touch}>{last && <img src={last.view || last.url} alt="" />}<b>{count}</b></m.span>סיום
            </button>}
          </span>
        </div>
      </footer>}
    </m.div>, document.body)
}
