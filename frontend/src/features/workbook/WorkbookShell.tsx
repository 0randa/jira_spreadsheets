// React: keep selection state and references to the mounted grid
import { useRef, useState } from 'react'

// Frontend hooks and types: coordinate loading, saving, refresh, and cell queries
import type { CellPosition, SpreadsheetGridHandle } from '@/features/grid/types'
import { useSheet } from '@/features/grid/useSheet'
import { useSheetSync } from '@/features/grid/useSheetSync'
import { useUnsavedChangesWarning } from '@/features/grid/useUnsavedChangesWarning'
import { useCellQuery } from '@/features/jira-query/useCellQuery'

// UI components: compose the single-sheet screen
import { SpreadsheetGrid } from '@/features/grid/SpreadsheetGrid'
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'
import { SpreadsheetToolbar } from '@/features/toolbar/SpreadsheetToolbar'
import { SheetStatus } from './SheetStatus'
import { WorksheetChooser } from './WorksheetChooser'
import { WorksheetTabs } from './WorksheetTabs'
import { WorkbookHeader } from './WorkbookHeader'

// Local styles: workbook layout
import styles from './WorkbookShell.module.css'

/** One real sheet, with a presentation-only worksheet chooser. */
export function WorkbookShell() {
  const sheet = useSheet()
  const hasDraft = useUnsavedChangesWarning(sheet.saveStatus.unsaved, sheet.cells)
  const gridRef = useRef<SpreadsheetGridHandle>(null)
  const selectedCellRef = useRef<CellPosition | null>(null)
  const [selectedCell, setSelectedCell] = useState<CellPosition | null>(null)
  const [isChoosing, setIsChoosing] = useState(false)
  const sheetButtonRef = useRef<HTMLButtonElement>(null)
  const data = sheet.load.state === 'ready' ? sheet.load.grid : null
  const sync = useSheetSync(data, gridRef, sheet.cells)
  const query = useCellQuery(gridRef, selectedCellRef, sheet.cells)

  const openSheet = () => {
    setIsChoosing(false)
    sheetButtonRef.current?.focus()
  }

  return (
    <>
      <WorkbookHeader hasWorksheet={sheet.load.state === 'ready'}
        isRefreshing={sync.isRefreshing} onRefresh={sync.refresh} isDisabled={isChoosing} />
      <div className={styles.workbook}>
        <div
          className={isChoosing ? styles.inactiveToolbar : undefined}
          ref={(element) => { if (element) element.inert = isChoosing }}
        >
          <SpreadsheetToolbar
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
        </div>
        <SheetStatus
          load={sheet.load}
          saveStatus={sheet.saveStatus}
          hasDraft={hasDraft}
          retryLoad={sheet.retryLoad}
          retrySave={sheet.retrySave}
          refreshMessage={sync.refreshMessage}
          filterLoading={query.filterResult?.state === 'loading'}
          filterError={query.filterResult?.state === 'error' ? query.filterResult.message : null}
        />
        <div id="worksheet-content" className={styles.content}>
          {/* Keep the grid's instance, data, size and pending work intact under the chooser. */}
          <div className={`${styles.grid} ${isChoosing ? styles.coveredGrid : ''}`} aria-hidden={isChoosing}>
            {data && (
              <SpreadsheetGrid
                ref={gridRef}
                data={data}
                cells={sheet.cells}
                selectedCell={selectedCell}
                onChange={sheet.onAfterChange}
                onSelection={(position) => {
                  selectedCellRef.current = position
                  // Updated grid props can report the existing selection again.
                  setSelectedCell(previous => previous?.rowIdx === position.rowIdx && previous.colIdx === position.colIdx
                    ? previous : position)
                }}
              />
            )}
          </div>
          {isChoosing && <WorksheetChooser onBack={openSheet} />}
        </div>
        <WorksheetTabs
          sheet={sheet.load.state === 'ready' ? sheet.load.sheet : null}
          isChoosing={isChoosing}
          onOpenSheet={openSheet}
          onAdd={() => setIsChoosing(true)}
          sheetButtonRef={sheetButtonRef}
        />
      </div>
    </>
  )
}
