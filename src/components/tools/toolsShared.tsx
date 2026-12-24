import React, { createContext, useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import * as pdfjsLib from 'pdfjs-dist'
import { useAnnotationsStore, usePDFStore, useUIStore } from '../../store'
import type { ShapeAnnotation } from '../../store/types'
import { Icon } from '../../ui/Icon'
import { Art } from '../../ui/Art'
import { Cta, Seg } from '../../ui/controls'

/**
 * Shared building blocks for the PDF tool panels — kept in one place so each
 * panel file stays about its own logic.
 */

export const EASE = 'cubic-bezier(0.23,1,0.32,1)'

export async function renderPageCanvas(pdfDoc: any, pageNum: number, scale: number): Promise<HTMLCanvasElement> {
  const page = await pdfDoc.getPage(pageNum)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = viewport.width
  canvas.height = viewport.height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvasContext: ctx, viewport }).promise
  page.cleanup()
  return canvas
}

/** Load the EDITED document (annotations + order + rotation baked) into pdf.js
 *  so raster exports (compress, to-image) include everything the user sees. */

type GetEdited = (o?: { withDecorations?: boolean; keepText?: boolean }) => Promise<Uint8Array>
export async function loadEditedForRender(getEdited: GetEdited, keepText = false): Promise<any> {
  const bytes = await getEdited({ withDecorations: true, keepText })
  const base = import.meta.env.BASE_URL || '/'
  return pdfjsLib.getDocument({
    data: bytes,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    disableFontFace: true,
    useSystemFonts: false,
    // What a font says of itself: its name, and whether it is bold
    fontExtraProperties: keepText,
  }).promise
}


/** The same, to take the text out of it. In a saved file a page with a cover is a
 *  picture; here it has its text, but for the pieces that a cover touches. */
export async function loadEditedForText(getEdited: GetEdited): Promise<any> {
  const doc = await loadEditedForRender(getEdited, true), { pageOrder } = usePDFStore.getState(), getPage = doc.getPage.bind(doc)
  const covers = useAnnotationsStore.getState().annotations.filter(a => a.type === 'shape' && a.redact) as ShapeAnnotation[]
  if (covers.length) doc.getPage = async (n: number) => {
    const page = await getPage(n), own = covers.filter(a => a.pageIndex === (pageOrder[n - 1] ?? n - 1)).map(a => a.rect)
    if (!own.length || Object.hasOwn(page, 'getTextContent')) return page
    const view = page.getViewport({ scale: 1 }), read = page.getTextContent.bind(page)
    const seen = ({ transform: [a, b, c, d, x, y], width, height }: any) => {
      const along = Math.hypot(a, b) || 1, up = Math.hypot(c, d) || 1, w = [a / along * width, b / along * width], h = [c / up * height, d / up * height]
      const at = [[x, y], [x + w[0], y + w[1]], [x + h[0], y + h[1]], [x + w[0] + h[0], y + w[1] + h[1]]].map(([x, y]) => view.convertToViewportPoint(x, y))
      const xs = at.map(p => p[0]), ys = at.map(p => p[1]), slack = (Math.max(...ys) - Math.min(...ys)) * 0.15
      return !own.some(r => Math.min(...xs) < r.x + r.width && Math.max(...xs) > r.x && Math.min(...ys) + slack < r.y + r.height && Math.max(...ys) - slack > r.y)
    }
    page.getTextContent = async (o?: object) => { const all = await read(o); return { ...all, items: all.items.filter((i: any) => !i.transform || seen(i)) } }
    return page
  }
  return doc
}

/** A new file made of what the pages look like, each in the size it had. */
export async function pagesAsPictures(doc: any, quality: number): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib'), out = await PDFDocument.create(), scale = quality < 0.5 ? 1 : 1.3
  for (let i = 1; i <= doc.numPages; i++) {
    const canvas = await renderPageCanvas(doc, i, scale), jpeg = canvas.toDataURL('image/jpeg', quality)
    const { width, height } = (await doc.getPage(i)).getViewport({ scale: 1 })
    canvas.width = 0
    out.addPage([width, height]).drawImage(await out.embedJpg(jpeg), { x: 0, y: 0, width, height })
  }
  doc.destroy()
  return out.save()
}

export function parseRanges(input: string, max: number): number[] {
  const result = new Set<number>()
  input.split(',').forEach(part => {
    const p = part.trim()
    if (!p) return
    const m = p.match(/^(\d+)\s*-\s*(\d+)$/)
    if (m) {
      const a = parseInt(m[1]), b = parseInt(m[2])
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= max) result.add(i)
    } else {
      const n = parseInt(p)
      if (n >= 1 && n <= max) result.add(n)
    }
  })
  return [...result].sort((a, b) => a - b)
}


export const Spinner = () => (
  <svg className="spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
    <path d="M21 12a9 9 0 11-6.219-8.56" strokeLinecap="round" />
  </svg>
)

/** Where a tool page on a PC wants the options: beside the files, not under them. */
export const SideSlot = createContext<HTMLElement | null>(null)

/** A tool's options and its one action. */
export const ToolSide: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const slot = useContext(SideSlot)
  return slot ? createPortal(children, slot) : <div className="options">{children}</div>
}

export const EmptyHint: React.FC = () => (
  <div className="empty"><Art name="open" /><b>פתח קובץ PDF כדי להשתמש בכלי זה</b></div>
)

export const InfoBar: React.FC<{ text: string }> = ({ text }) => <p className="m">{text}</p>

/** A quiet box for something worth knowing before going on. */
export const Notice: React.FC<React.HTMLAttributes<HTMLDivElement>> = props => (
  <div {...props} style={{ padding: '12px 16px', borderRadius: 16, background: 'var(--mint)', fontSize: 14, lineHeight: 1.6 }} />
)

export const FilePicker: React.FC<{ accept: string; multiple?: boolean; label: string; onPick: (files: File[]) => void; again?: boolean }> =
  ({ accept, multiple, label, onPick, again }) => {
    const ref = React.useRef<HTMLInputElement>(null)
    const [drag, setDrag] = useState(false)
    const wanted = (f: File) => accept.split(',').some(a => f.type === a || f.name.toLowerCase().endsWith(a.toLowerCase()))
    return (
      <div
        className={`drop ${drag ? 'over' : ''} ${again ? 'small' : ''}`}
        role="button" tabIndex={0}
        onClick={() => ref.current?.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ref.current?.click() } }}
        onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={e => {
          e.preventDefault(); e.stopPropagation(); setDrag(false)
          useUIStore.getState().setShowDropOverlay(false)
          const fs = Array.from(e.dataTransfer.files).filter(wanted)
          if (fs.length) onPick(multiple ? fs : fs.slice(0, 1))
        }}
      >
        <input ref={ref} type="file" accept={accept} multiple={multiple} hidden onClick={e => e.stopPropagation()}
          onChange={e => { const fs = Array.from(e.target.files || []); if (fs.length) onPick(fs); e.target.value = '' }} />
        {again ? <b className="row"><Icon name="plus" />{label}</b>
          : <><Art name="open" size={84} /><b>{label}</b><span className="m desktop-only">או גרירה לכאן</span></>}
      </div>
    )
  }

export const FileRow: React.FC<{ name: string; size: number; onRemove: () => void; note?: string; disabled?: boolean }> = ({ name, size, onRemove, note, disabled }) => (
  <div className="f">
    <Icon name="file" size={24} />
    <span className="grow"><b className="el">{name}</b><span className="m">{size < 1024 * 1024 ? `${Math.ceil(size / 1024)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`}{note && <b> · {note}</b>}</span></span>
    <button type="button" className="ib" aria-label={`הסר את ${name}`} disabled={disabled} onClick={onRemove}><Icon name="x" /></button>
  </div>
)

export const SegmentedControl = Seg<string>

/** The button's own text says what it is doing; the bar behind it fills meanwhile. */
export const PrimaryButton: React.FC<{ onClick: () => void; disabled?: boolean; busy?: boolean; children: React.ReactNode }> = Cta

export const GhostButton: React.FC<{ onClick: () => void; disabled?: boolean; children: React.ReactNode }> = ({ onClick, disabled, children }) => (
  <button type="button" className="pill" onClick={onClick} disabled={disabled} style={{ minHeight: 50 }}>{children}</button>
)
