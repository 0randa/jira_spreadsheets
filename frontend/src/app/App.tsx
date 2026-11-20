// Application UI: the sheet screen and its rendering-error fallback
import { WorkbookShell } from '@/features/workbook/WorkbookShell'
import { ErrorBoundary } from './ErrorBoundary'

/**
 * The root component: the Spreadsheets tab inside the error fallback.
 *
 * @returns the workbook shell wrapped in an ErrorBoundary
 */
export default function App() {
  return (
    <ErrorBoundary>
      <WorkbookShell />
    </ErrorBoundary>
  )
}
