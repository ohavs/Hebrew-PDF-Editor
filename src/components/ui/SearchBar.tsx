import React, { useEffect, useRef, useState } from 'react'
import * as m from 'motion/react-m'
import { Icon } from '../../ui/Icon'
import { IconButton } from '../../ui/controls'
import { glide } from '../../ui/motion'
import { usePDFStore, useUIStore, usePick } from '../../store'
import { searchDocument } from '../../utils/search'
import { documentTextStatus, explainEmptySearch, type TextStatus } from '../../utils/pageInspect'

/**
 * Floating document search bar. Debounced full-text search over all
 * pages; prev/next jump between matches (navigating to their pages).
 */
export const SearchBar: React.FC = () => {
  const { pdfDoc, setCurrentPage } = usePick(usePDFStore, 'pdfDoc', 'setCurrentPage')
  const { searchOpen, setSearchOpen, searchMatches, setSearchMatches, searchActiveIdx, setSearchActiveIdx } = usePick(useUIStore, 'searchOpen', 'setSearchOpen', 'searchMatches', 'setSearchMatches', 'searchActiveIdx', 'setSearchActiveIdx')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [textStatus, setTextStatus] = useState<TextStatus | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const runRef = useRef<{ cancelled: boolean } | null>(null)

  useEffect(() => {
    if (searchOpen) setTimeout(() => inputRef.current?.focus(), 50)
    else setQuery('')
  }, [searchOpen])

  // "Found nothing" and "there is nothing to find" look identical in a result
  // count, and only one of them is the user's fault
  useEffect(() => {
    let live = true
    if (!searchOpen || !pdfDoc) return
    documentTextStatus(pdfDoc).then(s => { if (live) setTextStatus(s) })
    return () => { live = false }
  }, [searchOpen, pdfDoc])

  // Debounced search
  useEffect(() => {
    if (!searchOpen || !pdfDoc) return
    if (runRef.current) runRef.current.cancelled = true
    if (!query.trim()) { setSearchMatches([]); return }
    const signal = { cancelled: false }
    runRef.current = signal
    setBusy(true)
    const t = setTimeout(async () => {
      const matches = await searchDocument(pdfDoc, query, signal)
      if (!signal.cancelled) {
        setSearchMatches(matches)
        setBusy(false)
        if (matches.length) setCurrentPage(matches[0].pageIndex)
      }
    }, 350)
    return () => { clearTimeout(t); signal.cancelled = true }
  }, [query, searchOpen, pdfDoc]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = (dir: 1 | -1) => {
    if (!searchMatches.length) return
    const next = (searchActiveIdx + dir + searchMatches.length) % searchMatches.length
    setSearchActiveIdx(next)
    setCurrentPage(searchMatches[next].pageIndex)
  }

  // Only worth saying once a search has actually come back with nothing
  const emptyReason = !busy && query.trim() && !searchMatches.length && textStatus
    ? explainEmptySearch(textStatus)
    : null

  if (!searchOpen) return null

  return (
    <m.div className="find no-print" role="search" initial={{ y: -14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={glide}>
      <Icon name="search" size={20} />
      <input ref={inputRef} value={query} placeholder="חיפוש במסמך…" aria-label="חיפוש במסמך" onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') go(e.shiftKey ? -1 : 1)
          if (e.key === 'Escape') setSearchOpen(false)
        }} />
      <span className="m" dir="ltr">{busy ? '…' : searchMatches.length ? `${searchActiveIdx + 1}/${searchMatches.length}` : query.trim() ? '0' : ''}</span>
      <IconButton icon="up" label="הקודם" size={20} disabled={!searchMatches.length} onClick={() => go(-1)} />
      <IconButton icon="down2" label="הבא" size={20} disabled={!searchMatches.length} onClick={() => go(1)} />
      <IconButton icon="x" label="סגור" size={20} onClick={() => setSearchOpen(false)} />
      {emptyReason && <div data-search-explains className="m" style={{ flexBasis: '100%' }}>{emptyReason}</div>}
    </m.div>
  )
}
