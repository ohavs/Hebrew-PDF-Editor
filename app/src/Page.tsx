import { memo, useEffect, useRef, useState } from 'react'
import { pageUrl, type InkStyle, type PageSize, type Point, type Rect } from './engine'
import { InkLayer } from './InkLayer'
import { TextEditor } from './TextEditor'
import { perf } from './perf'
import type { Tool } from './App'

interface Props {
  doc: number
  index: number
  size: PageSize
  top: number
  zoom: number
  revision: number
  tool: Tool
  ink: InkStyle
  textSize: number
  hits: { rect: Rect; current: boolean }[]
  onInk: (page: number, points: Point[]) => Promise<void>
  onText: (page: number, x: number, y: number, width: number, text: string) => Promise<void>
}

/** Resolves once `url` is ready to paint. The engine drops requests it is too busy for, so ask again. */
async function load(url: string, alive: () => boolean): Promise<string | null> {
  for (let attempt = 0; attempt < 20 && alive(); attempt++) {
    const img = new Image()
    img.src = attempt ? `${url}&a=${attempt}` : url
    try {
      await img.decode()
      return img.src
    } catch {
      await new Promise(r => setTimeout(r, 60 + attempt * 40))
    }
  }
  return null
}

export const Page = memo(function Page(props: Props) {
  const { doc, index, size, top, zoom, revision, tool, ink, textSize, hits, onInk, onText } = props
  const [shown, setShown] = useState<{ src: string; revision: number } | null>(null)
  const [draft, setDraft] = useState<{ x: number; y: number; width: number } | null>(null)
  const waiting = useRef<{ revision: number; done: () => void }[]>([])
  const newest = useRef(revision)
  newest.current = revision

  const width = size.width * zoom
  const height = size.height * zoom
  const pixels = Math.round(width * Math.min(window.devicePixelRatio, 3))

  useEffect(() => {
    let alive = true
    const started = performance.now()
    load(pageUrl(doc, index, pixels, revision), () => alive).then(src => {
      if (!alive || !src) return
      perf.pageShown(performance.now() - started)
      setShown({ src, revision })
    })
    return () => { alive = false }
  }, [doc, index, pixels, revision])

  // Release previews whose edits are now part of the image
  useEffect(() => {
    if (!shown) return
    waiting.current = waiting.current.filter(w => {
      if (w.revision > shown.revision) return true
      requestAnimationFrame(w.done)
      return false
    })
  }, [shown])
  useEffect(() => () => waiting.current.forEach(w => w.done()), [])

  const untilShown = () => new Promise<void>(done => {
    const timer = setTimeout(done, 4000)
    waiting.current.push({ revision: newest.current + 1, done: () => { clearTimeout(timer); done() } })
  })

  const place = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== 'text' || draft) return
    const box = e.currentTarget.getBoundingClientRect()
    // Hebrew grows leftwards, so the tap marks the right edge of the box
    const right = Math.min((e.clientX - box.left) / zoom, size.width - 8)
    const boxWidth = Math.min(Math.max(right - 8, 160), 340, size.width - 16)
    const x = Math.max(8, right - boxWidth)
    const y = (e.clientY - box.top) / zoom - textSize * 0.7
    setDraft({ x, y: Math.max(0, y), width: boxWidth })
  }

  return (
    <div className="page" data-loaded={!!shown} style={{ top, width, height }} onClick={place}>
      {shown && <img src={shown.src} alt={`עמוד ${index + 1}`} draggable={false} />}
      {hits.map(({ rect: r, current }, i) => (
        <div key={i} className={current ? 'hit current' : 'hit'}
          style={{ left: r.x * zoom, top: r.y * zoom, width: r.width * zoom, height: r.height * zoom }} />
      ))}
      {(tool === 'pen' || tool === 'highlighter') && (
        <InkLayer width={size.width} height={size.height} zoom={zoom} style={ink}
          onStroke={async points => { const shows = untilShown(); await onInk(index, points); await shows }} />
      )}
      {draft && (
        <TextEditor {...draft} size={textSize} zoom={zoom}
          onCancel={() => setDraft(null)}
          onDone={async text => {
            const shows = untilShown()
            await onText(index, draft.x, draft.y, draft.width, text)
            await shows
            setDraft(null)
          }} />
      )}
    </div>
  )
})
