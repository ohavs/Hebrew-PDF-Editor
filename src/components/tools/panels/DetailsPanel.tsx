import React, { useEffect, useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { renameDocument } from '../../../hooks/useDocuments'
import { DETAILS, readDetails, writeDetails, type About, type Details } from '../../../utils/details'
import { EmptyHint, GhostButton, InfoBar, PrimaryButton, ToolSide } from '../toolsShared'

const LABELS: Record<keyof Details, string> = { title: 'כותרת', author: 'מחבר', subject: 'נושא', keywords: 'מילות מפתח' }
const FIELDS = Object.keys(DETAILS) as Array<keyof Details>
const bare = (name: string) => name.replace(/\.pdf$/i, '')

export const DetailsPanel: React.FC = () => {
  const { pdfDoc, pdfBytes, fileName } = usePick(usePDFStore, 'pdfDoc', 'pdfBytes', 'fileName')
  const { addToast, confirm } = usePick(useUIStore, 'addToast', 'confirm')
  const [about, setAbout] = useState<About | null>(null)
  const [name, setName] = useState(bare(fileName))
  const [form, setForm] = useState<Details | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    setName(bare(fileName))
    if (!pdfDoc || !pdfBytes) return
    readDetails(pdfDoc, pdfBytes).then(a => { if (live) { setAbout(a); setForm(a.details) } }).catch(console.error)
    return () => { live = false }
  }, [pdfDoc, pdfBytes, fileName])

  if (!pdfDoc || !pdfBytes) return <EmptyHint />
  const differs = !!form && !!about && FIELDS.some(f => form[f].trim() !== about.details[f])
  const renamed = !!name.trim() && name.trim() !== bare(fileName)

  const write = async (next: About, clean?: boolean) => {
    const out = await writeDetails(pdfBytes, next, clean)
    // Unless another document came up meanwhile
    if (usePDFStore.getState().pdfBytes !== pdfBytes) return
    usePDFStore.setState({ pdfBytes: out, unsaved: true, hasUnsavedChanges: true })
  }
  const run = async (what: () => Promise<void>) => {
    setBusy(true)
    try { await what() } catch (e) { console.error(e); addToast('הפרטים לא נשמרו', 'error') } finally { setBusy(false) }
  }
  const save = () => run(async () => {
    if (differs) await write({ ...about!, details: Object.fromEntries(FIELDS.map(f => [f, form![f].trim()])) as Details })
    const now = renamed ? await renameDocument(fileName, name) : null
    addToast(now && bare(now) !== name.trim() ? `השם תפוס, המסמך נקרא "${bare(now)}"` : 'הפרטים נשמרו', 'success')
  })
  const clear = async () => {
    if (!await confirm({ title: 'ניקוי הפרטים', message: 'הכותרת, המחבר, הנושא, מילות המפתח, התאריך והתוכנה שבה נוצר הקובץ יימחקו ממנו. הדפים לא משתנים.', confirmLabel: 'ניקוי' })) return
    await run(async () => {
      await write({ details: { title: '', author: '', subject: '', keywords: '' }, made: '', with: '' }, true)
      addToast('הפרטים נוקו מהקובץ', 'success')
    })
  }

  const field = (key: string, label: string, value: string, change: (v: string) => void) => (
    <label key={key} className="stack" style={{ gap: 6 }}><b>{label}</b>
      <input className="t" value={value} dir="auto" disabled={!form} onChange={e => change(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (differs || renamed) && !busy) save() }} /></label>
  )
  const origin = about && [about.made && `נוצר ב-${about.made}`, about.with].filter(Boolean).join(' · ')
  return (
    <ToolSide>
      {field('name', 'שם המסמך', name, setName)}
      {FIELDS.map(f => field(f, LABELS[f], form?.[f] ?? '', v => setForm({ ...form!, [f]: v })))}
      {origin && <InfoBar text={origin} />}
      <PrimaryButton onClick={save} busy={busy} disabled={busy || !(differs || renamed)}>שמירת הפרטים</PrimaryButton>
      <GhostButton onClick={clear} disabled={busy || !about}>ניקוי כל הפרטים מהקובץ</GhostButton>
    </ToolSide>
  )
}
