import { useRef, useState } from 'react'
import { SpreadsheetGrid } from '@/features/grid/SpreadsheetGrid'
import type { SpreadsheetGridHandle } from '@/features/grid/types'
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'
import { EMPTY_FILTER } from '@/features/jira-query/fields'
import { SpreadsheetToolbar } from '@/features/toolbar/SpreadsheetToolbar'
import { WorksheetChooser } from './WorksheetChooser'
import { WorksheetTabs } from './WorksheetTabs'
import { WorkbookHeader } from './WorkbookHeader'
import { WorksheetActionsDialog } from './WorksheetActionsDialog'
import { usePreviewWorkbook } from './usePreviewWorkbook'
import styles from './WorkbookShell.module.css'

const jiraUnavailable = 'Jira queries and refresh are unavailable in preview. You can still edit the filter interface.'
const noDataRequest = () => {}
const unavailableQuery = async () => { throw new Error(jiraUnavailable) }

export default function PreviewWorkbook() {
  const workbook = usePreviewWorkbook()
  const { activeSheet, isChoosing } = workbook
  const gridRef = useRef<SpreadsheetGridHandle>(null)
  const sheetButtonRef = useRef<HTMLButtonElement>(null)
  const [filter, setFilter] = useState(EMPTY_FILTER)
  const [dialog, setDialog] = useState<{ action: 'rename' | 'delete'; id: string } | null>(null)
  const dialogSheet = workbook.sheets.find(sheet => sheet.id === dialog?.id)

  const navigate = (action: () => void) => {
    // Finish a cell still being typed before its grid instance is destroyed.
    gridRef.current?.commitEdit()
    action()
  }
  const returnToSheet = () => {
    workbook.closeChooser()
    sheetButtonRef.current?.focus()
  }

  return (
    <>
      <WorkbookHeader hasWorksheet={workbook.sheets.length > 0}
        isRefreshing={false} onRefresh={noDataRequest}
        refreshUnavailableReason="Jira refresh is unavailable in preview." />
      <div className={styles.workbook}>
        <SpreadsheetToolbar
          queryControl={
            <CellQueryDialog value={filter} onChange={setFilter} isApplying={false}
              onApply={noDataRequest} onRunJql={unavailableQuery} unavailableReason={jiraUnavailable} />
          }
        />
        <div id="worksheet-content" className={styles.content}>
          {isChoosing ? (
            <WorksheetChooser onCreateBlank={workbook.createBlank}
              onBack={activeSheet ? returnToSheet : undefined} />
          ) : activeSheet && (
            <div className={styles.grid}>
              <SpreadsheetGrid key={activeSheet.id} ref={gridRef} data={activeSheet.data}
                selectedCell={activeSheet.selection}
                onChange={(changes, source) => workbook.updateCells(activeSheet.id, changes, source)}
                onSelection={position => workbook.selectCell(activeSheet.id, position)} />
            </div>
          )}
        </div>
        {workbook.sheets.length > 0 && (
          <WorksheetTabs sheet={activeSheet} worksheets={workbook.sheets} isChoosing={isChoosing}
            sheetButtonRef={sheetButtonRef} onOpenSheet={returnToSheet}
            onAdd={() => navigate(workbook.openChooser)}
            onSelectSheet={id => navigate(() => workbook.selectSheet(id))}
            onRenameSheet={id => navigate(() => setDialog({ action: 'rename', id }))}
            onDeleteSheet={id => navigate(() => setDialog({ action: 'delete', id }))} />
        )}
        {dialog && dialogSheet && (
          <WorksheetActionsDialog key={`${dialog.action}:${dialog.id}`} action={dialog.action} sheet={dialogSheet}
            returnFocusRef={sheetButtonRef}
            onClose={() => setDialog(null)} onRename={workbook.renameSheet}
            onDelete={id => navigate(() => workbook.deleteSheet(id))} />
        )}
      </div>
    </>
  )
}
