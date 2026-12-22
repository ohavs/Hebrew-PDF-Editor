import React from 'react'
import { persistCurrentSession } from '../../hooks/useSessions'

interface State { hasError: boolean }

/**
 * Last line of defense: instead of a blank white screen on a render crash,
 * persist the current session and show a Hebrew recovery screen.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: unknown) {
    console.error('Fatal render error', error)
    // Best effort — save whatever the user was working on
    persistCurrentSession().catch(e => console.error('crash autosave failed', e))
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div className="empty" style={{ height: '100dvh', alignContent: 'center' }}>
        <b style={{ fontSize: 22 }}>משהו השתבש</b>
        <span className="m">העבודה נשמרה. טעינה מחדש תחזיר אותה.</span>
        <button type="button" className="pill dark-pill" onClick={() => window.location.reload()}>טען מחדש</button>
      </div>
    )
  }
}
