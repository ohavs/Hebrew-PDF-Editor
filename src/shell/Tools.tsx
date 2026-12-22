import React from 'react'
import { usePDFStore } from '../store'
import { TOOL_GROUPS, type ToolGroup } from '../tools/catalog'
import { Shelf } from './Shelf'
import { Frame } from './Shell'

const TONE: Record<ToolGroup, 'mint' | 'ink' | 'plain'> = { pages: 'mint', convert: 'ink', document: 'plain' }
const NEW = { id: 'create', label: 'מסמך חדש', desc: 'דפים ריקים לכתיבה' } as const

export const ToolsPage: React.FC<{ path: string }> = ({ path }) => {
  // What is open is what they work on
  const name = usePDFStore(s => s.pdfDoc ? s.fileName : '')
  return <Frame path={path}>
    <h1>כל הכלים</h1>
    {name && <p className="lead el">על הקובץ <bdi>{name}</bdi></p>}
    {TOOL_GROUPS.map(({ group, label, tools }, g) => (
      <div key={group} style={{ '--i': g * 3 + 1, marginTop: 16 } as React.CSSProperties}>
        <Shelf title={label} tone={TONE[group]} tools={group === 'document' ? [...tools, NEW] : tools} />
      </div>
    ))}
  </Frame>
}
