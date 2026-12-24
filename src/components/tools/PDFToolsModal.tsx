import React, { useEffect, useState } from 'react'
import { usePDFStore, usePick } from '../../store'
import { useLibrary } from '../../store/library'
import { useDownloadDocument } from '../../hooks/usePageOps'
import { TOOLS, GROUP_LABELS, toolById, type ToolGroup, type ToolId } from '../../tools/catalog'
import { Icon } from '../../ui/Icon'
import { Art } from '../../ui/Art'
import { Shelf } from '../../shell/Shelf'
import { Cta, IconButton } from '../../ui/controls'
import { OrganizePanel } from './panels/OrganizePanel'
import { MergePanel } from './panels/MergePanel'
import { SplitPanel } from './panels/SplitPanel'
import { ExtractPanel } from './panels/ExtractPanel'
import { CompressPanel } from './panels/CompressPanel'
import { WatermarkPanel } from './panels/WatermarkPanel'
import { ReversePanel } from './panels/ReversePanel'
import { ToImagePanel } from './panels/ToImagePanel'
import { FromImagePanel } from './panels/FromImagePanel'
import { ToWordPanel } from './panels/ToWordPanel'
import { FromWordPanel } from './panels/FromWordPanel'
import { ToExcelPanel } from './panels/ToExcelPanel'
import { PageNumbersPanel } from './panels/PageNumbersPanel'
import { ComparePanel } from './panels/ComparePanel'
import { FlipbookPanel } from './panels/FlipbookPanel'
import { MarksPanel } from './panels/MarksPanel'
import { UnlockPanel } from './panels/UnlockPanel'
import { ProtectPanel } from './panels/ProtectPanel'
import { CropPanel } from './panels/CropPanel'
import { BatchPanel } from './panels/BatchPanel'
import { DetailsPanel } from './panels/DetailsPanel'
import { ScanPanel } from './panels/ScanPanel'
import { ReadTextPanel } from './panels/ReadTextPanel'
import { HidePanel } from './panels/HidePanel'
import { useWaiting } from '../../privacy/waiting'

// In the editor, signing has a button of its own
const INSIDE = TOOLS.filter(t => t.id !== 'sign')

/** The toolbox inside the editor: every tool, on the open document. */
export const PDFToolsContent: React.FC<{ onClose: () => void; initial?: ToolId }> = ({ onClose, initial }) => {
  const [active, setActive] = useState<ToolId>(initial || 'organize')
  // Every group starts closed; the one you want is one tap away
  const [openGroup, setOpenGroup] = useState<ToolGroup | null>(null)
  const tool = toolById(active)!

  useEffect(() => {
    useLibrary.getState().setTool({ id: active, sheet: false })
    return () => useLibrary.getState().setTool(null)
  }, [active])

  return (
    <div className="toolbox">
      <div className="row" style={{ padding: '8px 14px' }}>
        <b className="grow" style={{ fontWeight: 700 }}>כלי PDF</b>
        <IconButton icon="x" label="סגור" size={20} onClick={onClose} />
      </div>
      <div className="row" style={{ padding: '0 14px 12px' }}>
        <Art name={tool.id} size={56} play key={tool.id} />
        <span className="grow"><b className="el">{tool.label}</b><span className="m el">{tool.desc}</span></span>
      </div>

      {/* Three headings are a choice; seventeen tools at once are a wall */}
      {(Object.keys(GROUP_LABELS) as ToolGroup[]).map(group => {
        const open = openGroup === group
        const tools = INSIDE.filter(t => t.group === group)
        return (
          <div key={group} className="fold">
            <button type="button" className="row" aria-expanded={open} onClick={() => setOpenGroup(open ? null : group)}>
              <b className="grow">{GROUP_LABELS[group]}</b>
              <span className="m">{tools.length}</span>
              <Icon name="down2" size={20} />
            </button>
            {/* 0fr to 1fr reaches the content's own height without measuring it.
                Hidden when closed, or a stray tab would walk into it. */}
            <div data-open={open}>
              <div>
                <Shelf small tone="plain" tools={tools} active={active} onPick={id => { setActive(id as ToolId); setOpenGroup(null) }} />
              </div>
            </div>
          </div>
        )
      })}

      <div className="scr"><div className="panel" style={{ padding: 14 }}><ToolPanel tool={active} /></div></div>
      {/* Finishing a tool never takes a detour */}
      <DownloadFooter />
    </div>
  )
}

/** The document with everything done to it, saved or shared from right here. */
export const DownloadFooter: React.FC<{ suffix?: string }> = ({ suffix }) => {
  const { pdfDoc } = usePick(usePDFStore, 'pdfDoc')
  const { download, share } = useDownloadDocument()
  const [busy, setBusy] = useState(false)
  if (!pdfDoc) return null
  const waiting = useWaiting(s => s.waiting)
  const run = async (action: () => Promise<boolean>) => {
    setBusy(true)
    try { await action() } finally { setBusy(false) }
  }
  if (waiting) return null
  return (
    <div className="foot row">
      <button type="button" className="ib" style={{ background: 'var(--card)', width: 56, height: 56, borderRadius: 18 }}
        aria-label="שתף" title="שתף" disabled={busy} onClick={() => run(() => share({ suffix }))}><Icon name="share" /></button>
      <span className="grow"><Cta onClick={() => run(() => download({ suffix }))} disabled={busy}><Icon name="down" />הורד PDF</Cta></span>
    </div>
  )
}

/** Routes the chosen tool to its panel. */
export const ToolPanel: React.FC<{ tool: ToolId }> = ({ tool }) => {
  switch (tool) {
    case 'scan': return <ScanPanel />
    case 'read-text': return <ReadTextPanel />
    case 'organize': return <OrganizePanel />
    case 'merge': return <MergePanel />
    case 'split': return <SplitPanel />
    case 'extract': return <ExtractPanel />
    case 'compress': return <CompressPanel />
    case 'watermark': return <WatermarkPanel />
    case 'batch': return <BatchPanel />
    case 'crop': return <CropPanel />
    case 'reverse': return <ReversePanel />
    case 'to-image': return <ToImagePanel />
    case 'from-image': return <FromImagePanel />
    case 'to-word': return <ToWordPanel />
    case 'from-word': return <FromWordPanel />
    case 'to-excel': return <ToExcelPanel />
    case 'page-numbers': return <PageNumbersPanel />
    case 'compare': return <ComparePanel />
    case 'flipbook': return <FlipbookPanel />
    case 'unlock': return <UnlockPanel />
    case 'protect': return <ProtectPanel />
    case 'hide': return <HidePanel />
    case 'details': return <DetailsPanel />
    case 'marks': return <MarksPanel />
    default: return null // signing happens on the page
  }
}
