// React: keep selection state and references to the mounted grid
import { useRef, useState } from 'react'

// Frontend hooks and types: coordinate loading, saving, refresh, and cell queries
import type { CellPosition, SpreadsheetGridHandle } from '@/features/grid/types'
import { useSheet } from '@/features/grid/useSheet'
import { useSheetSync } from '@/features/grid/useSheetSync'
import { useCellQuery } from '@/features/jira-query/useCellQuery'

// UI components: compose the single-sheet screen
import { SpreadsheetGrid } from '@/features/grid/SpreadsheetGrid'
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'
import { SpreadsheetToolbar } from '@/features/toolbar/SpreadsheetToolbar'
import { SheetStatus } from './SheetStatus'

// Local styles: workbook layout
import styles from './WorkbookShell.module.css'

/** Composes today's single sheet. Sheet tabs belong to a subsequent feature. */
export function WorkbookShell() {
  const sheet = useSheet()
  const gridRef = useRef<SpreadsheetGridHandle>(null)
  const selectedCellRef = useRef<CellPosition | null>(null)
  const [selectedCell, setSelectedCell] = useState<CellPosition | null>(null)
  const data = sheet.load.state === 'ready' ? sheet.load.grid : null
  const sync = useSheetSync(data, gridRef)
  const query = useCellQuery(gridRef, selectedCellRef, sheet.enqueue)

  return (
    <div className={styles.workbook}>
      <SpreadsheetToolbar
        isRefreshing={sync.isRefreshing}
        onRefresh={sync.refresh}
        queryControl={
          <CellQueryDialog
            value={query.filter}
            onChange={query.handleFilterChange}
            onRunJql={query.handleRunJql}
            isApplying={query.filterResult?.state === 'loading'}
            onApply={query.handleApplyFilter}
          />
        }
      />
      <SheetStatus
        load={sheet.load}
        saveError={sheet.saveError}
        retryLoad={sheet.retryLoad}
        retrySave={sheet.retrySave}
        refreshMessage={sync.refreshMessage}
        filterLoading={query.filterResult?.state === 'loading'}
        filterError={query.filterResult?.state === 'error' ? query.filterResult.message : null}
      />
      {data && (
        <SpreadsheetGrid
          ref={gridRef}
          data={data}
          selectedCell={selectedCell}
          onChange={sheet.onAfterChange}
          onSelection={(position) => {
            selectedCellRef.current = position
            setSelectedCell(position)
          }}
        />
      )}
    </div>
  )
}
