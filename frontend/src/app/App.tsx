// Application UI: the sheet screen and its rendering-error fallback
import { WorkbookShell } from '@/features/workbook/WorkbookShell'
import { ErrorBoundary } from './ErrorBoundary'

export default function App() {
  return (
    <ErrorBoundary>
      <WorkbookShell />
    </ErrorBoundary>
  )
}
