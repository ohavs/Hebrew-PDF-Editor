import React, { useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/controls'
import { glide, touch } from '../ui/motion'

/** Cards or rows on a PC, the same choice for every list of files. */
export function useCards() {
  const [cards, setCards] = useState(() => localStorage.getItem('docsView') !== 'list')
  const view = (v: boolean) => { setCards(v); localStorage.setItem('docsView', v ? 'cards' : 'list') }
  const switcher = <>
    <IconButton icon="grid" label="תצוגת כרטיסים" on={cards} onClick={() => view(true)} />
    <IconButton icon="list" label="תצוגת רשימה" on={!cards} onClick={() => view(false)} />
  </>
  return { cards, switcher }
}

/** What is chosen in a list, in the order it was. */
export function useChoice() {
  const [chosen, setChosen] = useState<string[]>([])
  return {
    chosen,
    pick: (id: string) => setChosen(c => c.includes(id) ? c.filter(x => x !== id) : [...c, id]),
    clear: () => setChosen([]),
  }
}
export type Choice = ReturnType<typeof useChoice>

/** What can be done with the chosen ones, at the bottom of the window. */
export const SelBar: React.FC<{ count: number; words: [one: string, many: string]; onClear: () => void; children: React.ReactNode }> = ({ count, words, onClear, children }) => (
  <AnimatePresence>
    {count > 0 && (
      <m.div className="selbar" role="toolbar" aria-label="פעולות על הנבחרים"
        initial={{ y: 90, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 90, opacity: 0, transition: { duration: 0.18 } }} transition={glide}>
        {children}
        <span className="grow" />
        <m.b key={count} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={touch}>{count === 1 ? words[0] : `${count} ${words[1]}`}</m.b>
        <IconButton icon="x" label="ביטול הבחירה" onClick={onClear} />
      </m.div>
    )}
  </AnimatePresence>
)

export const Card: React.FC<{
  id: string; name: string; note: React.ReactNode; picture: React.ReactNode; i: number
  chosen?: boolean; onPick?: () => void; onOpen: (e: React.MouseEvent) => void
  onDrag?: (e: React.DragEvent) => void
  children?: React.ReactNode
}> = ({ id, name, note, picture, i, chosen, onPick, onOpen, onDrag, children }) => (
  <article className={`card d ${chosen ? 'sel' : ''}`} data-doc={id} style={{ '--i': i } as React.CSSProperties} draggable={!!onDrag} onDragStart={onDrag}>
    <button type="button" className="open" aria-label={`פתיחת ${name}`} onClick={onOpen} />
    <div className="pv">{picture}</div>
    <div className="meta">
      <div className="grow"><b className="el">{name}</b><span className="m el">{note}</span></div>
      {children}
    </div>
    {onPick && <button type="button" className="ck" aria-label={`בחירת ${name}`} aria-pressed={chosen} onClick={onPick}><Icon name="check" size={18} /></button>}
  </article>
)

const grown = new Map<string, number>()
const STEP = 60
/**
 * A long list, as much of it as was scrolled to; `end` goes after it. How far
 * it went is remembered, so that coming back finds the same place.
 */
export function useMore<T>(all: T[], key: string): { some: T[]; end: React.ReactNode } {
  const [, redraw] = useState(0)
  const n = grown.get(key) ?? STEP
  const ref = useRef<HTMLDivElement>(null), more = all.length > n
  useLayoutEffect(() => {
    if (!more) return
    const eye = new IntersectionObserver(([e]) => { if (e.isIntersecting) { grown.set(key, n + STEP); redraw(x => x + 1) } }, { rootMargin: '900px' })
    eye.observe(ref.current!)
    return () => eye.disconnect()
  }, [more, n, key])
  return { some: more ? all.slice(0, n) : all, end: more ? <div ref={ref} style={{ height: 1 }} /> : null }
}
