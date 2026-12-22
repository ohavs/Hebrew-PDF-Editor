import React from 'react'
import { TOOL_GROUPS, type ToolGroup } from '../tools/catalog'
import { Shelf } from './Shelf'
import { Frame } from './Shell'

const TONE: Record<ToolGroup, 'mint' | 'ink' | 'plain'> = { pages: 'mint', convert: 'ink', document: 'plain' }
const NEW = { id: 'create', label: 'מסמך חדש', desc: 'דפים ריקים לכתיבה' } as const

export const ToolsPage: React.FC<{ path: string }> = ({ path }) => (
  <Frame path={path}>
    <h1>כל הכלים</h1>
    {TOOL_GROUPS.map(({ group, label, tools }, g) => (
      <div key={group} style={{ '--i': g * 3 + 1, marginTop: 16 } as React.CSSProperties}>
        <Shelf title={label} tone={TONE[group]} tools={group === 'document' ? [...tools, NEW] : tools} />
      </div>
    ))}
  </Frame>
)
