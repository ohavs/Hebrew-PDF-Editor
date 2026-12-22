import React from 'react'
import { useNavigate } from 'react-router-dom'
import type { Tool } from '../tools/catalog'
import { Art, type ArtName } from '../ui/Art'

interface Item { id: ArtName; label: string; desc?: string }

/** Tools lying on a table. `tone` is the table's colour. */
export const Shelf: React.FC<{
  tools: Array<Item | Tool>
  tone: 'mint' | 'ink' | 'plain'
  title?: string
  /** Chosen inside the editor, where going to a page would leave the document */
  onPick?: (id: string) => void
  active?: string
  small?: boolean
  play?: boolean
  children?: React.ReactNode
}> = ({ tools, tone, title, onPick, active, small, play, children }) => {
  const navigate = useNavigate()
  const go = onPick ?? ((id: string) => navigate(id === 'create' ? '/create' : `/tools/${id}`))
  return (
    <section className={`shelf ${tone} ${small ? 'small' : ''}`} aria-label={title}>
      {title && <h2>{title}</h2>}
      <div className={`shelf-row ${tools.length === 6 ? 'six' : ''}`}>
        {tools.map(t => (
          <button key={t.id} type="button" className="tool-go" aria-pressed={onPick && active !== undefined ? active === t.id : undefined} onClick={() => go(t.id)}>
            <Art name={t.id} play={play} />
            <b>{t.label}</b>{!small && t.desc && <span className="m desktop-only">{t.desc}</span>}
          </button>
        ))}
      </div>
      {children}
    </section>
  )
}

/** The same drawings in a list, for search results. */
export const ToolRow: React.FC<{ tool: Tool; i?: number }> = ({ tool, i }) => {
  const navigate = useNavigate()
  return (
    <button type="button" className="tool-go line" style={{ '--i': i } as React.CSSProperties} onClick={() => navigate(`/tools/${tool.id}`)}>
      <Art name={tool.id} size={58} /><span className="grow"><b>{tool.label}</b><span className="m">{tool.desc}</span></span>
    </button>
  )
}
