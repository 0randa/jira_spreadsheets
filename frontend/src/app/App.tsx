// Application UI: the sheet screen and its rendering-error fallback
import { WorkbookShell } from '@/features/workbook/WorkbookShell'
import { ErrorBoundary } from './ErrorBoundary'
import { lazy, Suspense } from 'react'
import { isWorkspacePreview } from './previewMode'

const PreviewWorkbook = import.meta.env.DEV
  ? lazy(() => import('@/features/workbook/PreviewWorkbook')) : null

export default function App() {
  return (
    <ErrorBoundary>
      {isWorkspacePreview && PreviewWorkbook ? (
        <Suspense fallback={<div role="status">Loading workspace preview…</div>}>
          <PreviewWorkbook />
        </Suspense>
      ) : <WorkbookShell />}
    </ErrorBoundary>
  )
}
