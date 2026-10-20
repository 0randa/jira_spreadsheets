// React: catch rendering errors and type the fallback's children
import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unable to render the spreadsheet:', error, info)
  }

  render() {
    if (this.state.failed) {
      return <div role="alert">The spreadsheet could not be displayed. Reload the page to try again.</div>
    }
    return this.props.children
  }
}
