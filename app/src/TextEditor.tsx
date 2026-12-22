import { useLayoutEffect, useRef, useState } from 'react'

/** Vowel points and cantillation, which need a font that positions them. */
export const hasPoints = (text: string) => /[\u0591-\u05c7]/.test(text)

interface Props {
  x: number
  y: number
  width: number
  size: number
  zoom: number
  onDone: (text: string) => Promise<void>
  onCancel: () => void
}

/** Typing happens in a real text area, so keyboards, IMEs and spelling all just work. */
export function TextEditor({ x, y, width, size, zoom, onDone, onCancel }: Props) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => { area.current?.focus() }, [])
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = '0'
    el.style.height = `${el.scrollHeight}px`
  }, [text, zoom])

  const done = async () => {
    if (busy) return
    if (!text.trim()) return onCancel()
    setBusy(true)
    try { await onDone(text) } catch { setBusy(false) }
  }

  return (
    <div className="editor" style={{ left: x * zoom, top: y * zoom, width: width * zoom }} onClick={e => e.stopPropagation()}>
      <textarea
        ref={area}
        aria-label="טקסט חדש"
        dir={text ? 'auto' : 'rtl'}
        value={text}
        readOnly={busy}
        style={{ fontSize: size * zoom, fontFamily: hasPoints(text) ? 'Noto Sans Hebrew' : 'Heebo' }}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Escape') onCancel()
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void done()
        }}
      />
      {!busy && (
        <div className="editor-actions">
          <button className="primary" onClick={done}>הוסף</button>
          <button onClick={onCancel}>ביטול</button>
        </div>
      )}
    </div>
  )
}
