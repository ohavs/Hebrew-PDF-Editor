import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePDFStore, useUIStore, usePick } from '../store'
import { useLibrary } from '../store/library'
import { useIsMobile } from '../hooks/useIsMobile'
import { useMayLeave } from '../hooks/useLeave'
import { useDocuments, closeDocument } from '../hooks/useDocuments'
import { sessionIdForName } from '../utils/sessions'
import { OWN_FILES, type Tool, type ToolId } from '../tools/catalog'
import { ToolPanel, DownloadFooter } from '../components/tools/PDFToolsModal'
import { SideSlot } from '../components/tools/toolsShared'
import { Icon } from '../ui/Icon'
import { Art } from '../ui/Art'
import { DocRow, Thumb, pagesText } from './Docs'
import { Frame, Loading, pickFile } from './Shell'

/** These change the open document, which is then saved from here. */
const IN_PLACE: ToolId[] = ['organize', 'crop', 'reverse', 'watermark', 'page-numbers', 'marks', 'details', 'read-text', 'hide']

export const ToolPage: React.FC<{ tool: Tool; path: string }> = ({ tool, path }) => {
  const navigate = useNavigate()
  const phone = useIsMobile()
  const { pdfDoc, isLoading } = usePick(usePDFStore, 'pdfDoc', 'isLoading')
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const own = OWN_FILES.includes(tool.id)
  const ready = own || !!pdfDoc

  useEffect(() => {
    const mine = { id: tool.id, sheet: true }
    useLibrary.getState().setTool(mine)
    // From one tool straight to another: this one leaves after the next has come
    return () => { if (useLibrary.getState().tool === mine) useLibrary.getState().setTool(null) }
  }, [tool.id])

  // Signing happens on the page itself, so the tool is the way there
  const sign = () => { useLibrary.getState().setSign(true); navigate('/editor') }

  return (
    <Frame path={path} back="/tools">
      <div className="tool-head"><span className="grow"><h1>{tool.label}</h1><p className="lead">{tool.desc}</p></span><Art name={tool.id} size={phone ? 104 : 120} play /></div>
      <div className="toolpage" style={{ '--i': 2 } as React.CSSProperties}>
        {isLoading && !own ? <Loading /> : !ready ? <Choose /> : (
          <SideSlot.Provider value={phone ? null : slot}>
            <div className="tool">
              <div className="panel">
                {!own && <OpenFile />}
                {tool.id === 'sign'
                  ? <button type="button" className="cta" onClick={sign}><Icon name="sign" />המשך לחתימה</button>
                  : <ToolPanel tool={tool.id} />}
                {IN_PLACE.includes(tool.id) && <DownloadFooter suffix={tool.id === 'details' ? '' : undefined} />}
              </div>
              {!phone && <aside className="side2" ref={setSlot} />}
            </div>
          </SideSlot.Provider>
        )}
      </div>
    </Frame>
  )
}

/** The document the tool works on. */
const OpenFile: React.FC = () => {
  const navigate = useNavigate()
  const { fileName, pageCount } = usePick(usePDFStore, 'fileName', 'pageCount')
  const may = useMayLeave()
  const d = useLibrary(s => s.documents.find(x => x.id === sessionIdForName(fileName)))
  return (
    <div className="f" data-open-file>
      <span className="th"><Thumb d={d ?? { thumbnail: '' }} /></span>
      <span className="grow"><b className="el">{fileName}</b><span className="m">{pagesText(pageCount)}</span></span>
      <button type="button" className="pill desktop-only" onClick={() => { useUIStore.getState().setEditing(true); navigate('/editor') }}>פתח בעורך</button>
      <button type="button" className="ib mobile-only" aria-label="פתח בעורך" onClick={() => navigate('/editor')}><Icon name="edit" /></button>
      <button type="button" className="ib" aria-label="החלפת הקובץ" title="החלפת הקובץ" onClick={pickFile}><Icon name="open" /></button>
      <button type="button" className="ib" aria-label="סגירת הקובץ" title="סגירת הקובץ" onClick={async () => { if (await may()) closeDocument() }}><Icon name="x" /></button>
    </div>
  )
}

/** No document yet: open one, or take a recent one. */
const Choose: React.FC = () => {
  const documents = useLibrary(s => s.documents)
  const { openSaved } = useDocuments()
  const phone = useIsMobile()
  return (
    <div style={phone ? undefined : { maxWidth: 640 }}>
      <button type="button" className="drop" onClick={pickFile}>
        <Art name="open" size={84} /><b>בחירת קובץ</b><span className="m">{phone ? 'PDF מהמכשיר' : 'או גרירה לכאן'}</span>
      </button>
      {documents.length > 0 && <>
        <h2>או מסמך אחרון</h2>
        <div className="stack">
          {documents.slice(0, 6).map(d => <DocRow key={d.id} d={d} onOpen={() => openSaved(d, null)} />)}
        </div>
      </>}
    </div>
  )
}
