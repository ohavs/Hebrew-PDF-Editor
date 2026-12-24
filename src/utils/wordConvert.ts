// Word (docx) → text boxes, on the device.
// Paragraphs and page breaks survive; layout, pictures and tables do not.
// The other way, a document → Word, is in src/layout.
import { unzipSync, strFromU8 } from 'fflate'

export interface DocParagraph {
  text: string
  rtl: boolean
}

// ─── DOCX → paragraphs ────────────────────────────────────────────────────────

/** Parse a .docx file into a flat list of paragraphs (page breaks → markers). */
export function parseDocx(bytes: Uint8Array): DocParagraph[] {
  // Old binary .doc files start with the OLE2 signature — not a zip at all
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new Error('LEGACY_DOC')
  }
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    throw new Error('NOT_DOCX')
  }
  // Some producers name the main part differently (document2.xml etc.)
  const mainPart = files['word/document.xml']
    ? 'word/document.xml'
    : Object.keys(files).find(k => /^word\/document\d*\.xml$/.test(k))
  const doc = mainPart ? files[mainPart] : undefined
  if (!doc) throw new Error('NOT_DOCX')
  const xml = new DOMParser().parseFromString(strFromU8(doc), 'application/xml')
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const out: DocParagraph[] = []
  const paragraphs = xml.getElementsByTagNameNS(W, 'p')
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i]
    const texts = p.getElementsByTagNameNS(W, 't')
    let text = ''
    for (let j = 0; j < texts.length; j++) text += texts[j].textContent || ''
    const breaks = p.getElementsByTagNameNS(W, 'br')
    let hasPageBreak = false
    for (let j = 0; j < breaks.length; j++) {
      if (breaks[j].getAttributeNS(W, 'type') === 'page' || breaks[j].getAttribute('w:type') === 'page') hasPageBreak = true
    }
    out.push({ text, rtl: /[֐-׿]/.test(text) })
    if (hasPageBreak) out.push({ text: '\f', rtl: false }) // page-break marker
  }
  return out
}

// ─── Paragraphs → editable text boxes ─────────────────────────────────────────

export interface LaidOutBox {
  pageIndex: number
  x: number
  y: number
  width: number
  height: number
  text: string
  rtl: boolean
}

/**
 * Lay paragraphs out on A4 pages as TEXT BOXES (natural display px = PDF
 * points) — the "open in editor" path, where every paragraph becomes a live,
 * editable TextBox annotation instead of baked pixels.
 */
export function layoutParagraphsToBoxes(paras: DocParagraph[]): { pageCount: number; boxes: LaidOutBox[] } {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const fontSize = 12
  const lineH = fontSize * 1.4
  const margin = 56
  const contentW = 595 - margin * 2
  ctx.font = `${fontSize}px 'Heebo', Arial, sans-serif`

  const boxes: LaidOutBox[] = []
  let pageIndex = 0
  let y = margin

  for (const para of paras) {
    if (para.text === '\f') { pageIndex++; y = margin; continue }
    if (!para.text.trim()) { y += lineH * 0.6; continue }

    // Count wrapped lines to estimate the box height (TextBox auto-grows,
    // so a close estimate is enough)
    const words = para.text.split(/\s+/)
    let line = ''
    let lines = 1
    for (const word of words) {
      const probe = line ? `${line} ${word}` : word
      if (ctx.measureText(probe).width > contentW - 14 && line) { lines++; line = word }
      else line = probe
    }
    const height = lines * lineH + 10

    if (y + height > 842 - margin && y > margin) { pageIndex++; y = margin }

    boxes.push({
      pageIndex,
      x: margin, y,
      width: contentW, height,
      text: para.text,
      rtl: para.rtl,
    })
    y += height + lineH * 0.35
  }

  return { pageCount: pageIndex + 1, boxes }
}

// ─── Paragraphs → PDF (rasterized pages, Hebrew-safe) ────────────────────────

const PAGE_W = 595, PAGE_H = 842 // A4 points
const MARGIN = 56
const FONT_SIZE = 12
const LINE_H = FONT_SIZE * 1.6
const SCALE = 3

/** Render paragraphs onto A4-sized canvases (returns PNG data URLs). */
export function renderParagraphsToPages(paras: DocParagraph[]): string[] {
  const pages: string[] = []
  let canvas = newPage()
  let ctx = canvas.getContext('2d')!
  let y = MARGIN

  const flush = () => {
    pages.push(canvas.toDataURL('image/png'))
    canvas = newPage()
    ctx = canvas.getContext('2d')!
    y = MARGIN
  }

  function newPage(): HTMLCanvasElement {
    const c = document.createElement('canvas')
    c.width = PAGE_W * SCALE
    c.height = PAGE_H * SCALE
    const cx = c.getContext('2d')!
    cx.fillStyle = '#ffffff'
    cx.fillRect(0, 0, c.width, c.height)
    return c
  }

  const setFont = () => {
    ctx.font = `${FONT_SIZE * SCALE}px 'Heebo', Arial, sans-serif`
    ctx.fillStyle = '#111'
    ctx.textBaseline = 'alphabetic'
  }

  for (const para of paras) {
    if (para.text === '\f') { flush(); continue }
    if (!para.text.trim()) { y += LINE_H * 0.6; continue }
    setFont()
    ctx.direction = para.rtl ? 'rtl' : 'ltr'
    ctx.textAlign = para.rtl ? 'right' : 'left'
    const anchorX = (para.rtl ? PAGE_W - MARGIN : MARGIN) * SCALE
    const maxWidth = (PAGE_W - MARGIN * 2) * SCALE

    // word-wrap
    const words = para.text.split(/\s+/)
    let line = ''
    const lines: string[] = []
    for (const word of words) {
      const probe = line ? `${line} ${word}` : word
      if (ctx.measureText(probe).width > maxWidth && line) { lines.push(line); line = word }
      else line = probe
    }
    if (line) lines.push(line)

    for (const l of lines) {
      if (y + LINE_H > PAGE_H - MARGIN) flush()
      setFont()
      ctx.direction = para.rtl ? 'rtl' : 'ltr'
      ctx.textAlign = para.rtl ? 'right' : 'left'
      ctx.fillText(l, anchorX, (y + FONT_SIZE) * SCALE)
      y += LINE_H
    }
    y += LINE_H * 0.35 // paragraph spacing
  }

  pages.push(canvas.toDataURL('image/png'))
  return pages
}
