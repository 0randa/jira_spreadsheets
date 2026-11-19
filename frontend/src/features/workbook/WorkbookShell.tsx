import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CellChange, ChangeSource } from 'handsontable'
import { downloadCsv, downloadPdf } from '@/features/import-export/exportSheet'
import type { ExportFormat } from '@/features/import-export/exportSheet'
import type { CellPosition, SpreadsheetGridHandle } from '@/features/grid/types'
import { useSheet } from '@/features/grid/useSheet'
import { useSheetSync } from '@/features/grid/useSheetSync'
import { useUnsavedChangesWarning } from '@/features/grid/useUnsavedChangesWarning'
import { useCellQuery } from '@/features/jira-query/useCellQuery'
import { SpreadsheetGrid } from '@/features/grid/SpreadsheetGrid'
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'
import { SpreadsheetToolbar } from '@/features/toolbar/SpreadsheetToolbar'
import { FormulaBar } from '@/features/toolbar/FormulaBar'
import { autoSumFormula } from '@/features/toolbar/autoSum'
import type { AutoSumFunction } from '@/features/toolbar/autoSum'
import { changesToInputs } from '@/features/grid/grid'
import { JiraTableGrid, type TableGridHandle } from '@/features/jira-table/JiraTableGrid'
import { SheetFilterControl } from '@/features/jira-table/SheetFilterControl'
import { useTable } from '@/features/jira-table/tableState'
import { formulaBarCell } from '@/features/jira-table/table'
import { AVAILABLE_COL, formulaBarCell as capacityFormulaBarCell, sprintLabel } from '@/features/capacity/capacityCells'
import type { CapacitySnapshot } from '@/features/capacity/capacityState'
import type { CellState } from '@/features/grid/cellState'
import type { TableSnapshot } from '@/features/jira-table/tableState'
import { SheetStatus } from './SheetStatus'
import { WorksheetChooser } from './WorksheetChooser'
import { WorksheetActionsDialog } from './WorksheetActionsDialog'
import { WorksheetTabs } from './WorksheetTabs'
import { WorkbookHeader } from './WorkbookHeader'
import { SheetBadges } from './SheetBadges'
import { WorkbookMessages } from './WorkbookMessages'
import { useWorkbook } from './useWorkbook'
import { useCellFormatting } from './useCellFormatting'
import type { LineChange } from './workbookState'
import styles from './WorkbookShell.module.css'
import { CapacityGrid, type CapacityGridHandle } from '@/features/capacity/capacityGrid'

/** Subscribe stand-in for sheets with no capacity store; it never fires. */
const noSubscribe = () => () => {}

/** Snapshot stand-in for sheets with no capacity store. */
const noSnapshot = () => null

/**
 * What the formula bar shows for the selected cell, and whether it can be edited.
 * the text is as written, e.g. =SUM(A1:A3), not its result
 *
 * @param selection the selected cell, or null
 * @param capacitySnapshot the capacity sheet's rows, null on other sheets
 * @param tableSnapshot the From Jira table, null on other sheets
 * @param cells the cell grid's values, null before it loads
 * @returns the text, and true if the cell can't be edited from the bar
 */
function getFormulaBarCell(
  selection: CellPosition | null,
  capacitySnapshot: CapacitySnapshot | null,
  tableSnapshot: TableSnapshot | null,
  cells: CellState | null,
): { text: string; isReadOnly: boolean } {
  if (!selection) return { text: '', isReadOnly: false }
  if (capacitySnapshot) {
    return capacityFormulaBarCell(capacitySnapshot.rows, capacitySnapshot.customColumns, selection)
  }
  if (tableSnapshot) return formulaBarCell(tableSnapshot.data, selection)
  return { text: cells?.snapshot(selection)?.display ?? '', isReadOnly: false }
}

/**
 * The whole Spreadsheets tab.
 * owns the worksheet list, the open sheet, the toolbar and the header messages.
 * cell formatting lives in useCellFormatting
 *
 * @returns the header, toolbar, grid and worksheet tabs
 */
export function WorkbookShell() {
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [exportError, setExportError] = useState('')

  const { workbook, session, sessions, ...workspace } = useWorkbook()
  const capacitySnapshot = useSyncExternalStore(
    session?.capacity?.subscribe ?? noSubscribe,
    session?.capacity?.getSnapshot ?? noSnapshot,
  )
  const sheet = useSheet(session, workbook)
  // From Jira sheets get their own table, toolbar and refresh instead of the cell grid
  const table = session?.table ?? null
  const tableSnapshot = useTable(table)
  const hasDraft = useUnsavedChangesWarning(sessions.some(item => item.saveStatus.unsaved), sheet.cells)

  const gridRef = useRef<SpreadsheetGridHandle>(null)
  const capacityRef = useRef<CapacityGridHandle>(null)
  const tableRef = useRef<TableGridHandle>(null)
  const selectedCellRef = useRef<CellPosition | null>(null)
  useEffect(() => { selectedCellRef.current = session?.selection ?? null }, [session])
  const sheetButtonRef = useRef<HTMLButtonElement>(null)

  const data = sheet.load.state === 'ready' && 'grid' in sheet.load
    ? sheet.load.grid
    : null
  const {
    cellFormatting, currentFormatting, toggleFormatting, setFillColor, setAlign, setBorder,
    formatError, setFormatError,
  } = useCellFormatting(session, gridRef, capacityRef, tableRef)

  /**
   * Writes the toolbar Sum formula for the selection.
   * goes through commitFormulaBar so it saves and undoes like typing
   *
   * @param fn the function picked in the Sum menu
   */
  const autoSum = (fn: AutoSumFunction) => {
    const grid = activeGrid()
    if (!grid) return
    grid.commitEdit()
    const result = autoSumFormula(grid.getData(), grid.getSelectedRanges(), fn)
    if (!result) {
      setFormatError('Select a cell below or beside some numbers.')
      return
    }
    // Jira cells can't be typed in, and Available (hrs) only takes numbers
    const target = getFormulaBarCell(result.position, capacitySnapshot, tableSnapshot, sheet.cells)
    const isAvailableHours = Boolean(session?.capacity) && result.position.colIdx === AVAILABLE_COL
    if (target.isReadOnly || isAvailableHours) {
      setFormatError('Sum can only go in a custom column here.')
      return
    }
    commitFormulaBar(result.position, result.formula)
  }

  const sync = useSheetSync(session?.id ?? null, data, gridRef, sheet.cells, session?.sync)
  const query = useCellQuery(gridRef, selectedCellRef, sheet.cells, session?.query)

  // the refresh notice for the open sheet's kind
  let syncMessage: string
  if (table) {
    syncMessage = tableSnapshot?.message ?? ''
  } else if (session?.capacity) {
    syncMessage = capacitySnapshot?.notice ?? ''
  } else {
    syncMessage = sync.refreshMessage ?? ''
  }
  // a failed row or column delete is shown first, in the same slot
  const refreshMessage = session?.lineError || syncMessage

  let refreshFailed: boolean
  if (table) {
    refreshFailed = Boolean(tableSnapshot?.message)
  } else {
    // guesses from the wording; an isError flag from the source would be better (deferred)
    refreshFailed = /fail|couldn.t|error/i.test(refreshMessage)
  }

  /**
   * The latest grid handlers.
   * the grid is memoised, so it gets stable callbacks that call these
   */
  const gridEvents = useRef<{ onChange: typeof sheet.onAfterChange; onSelection: (position: CellPosition) => void }>(
    { onChange: sheet.onAfterChange, onSelection: () => {} })
  useEffect(() => {
    gridEvents.current = {
      onChange: sheet.onAfterChange,
      onSelection: position => {
        selectedCellRef.current = position
        if (session) workbook.selectCell(session.id, position)
        query.handleCellSelect(position)
      },
    }
  })

  /** Stable handler for grid edits; passes them to the latest onChange. */
  const onGridChange = useCallback((changes: CellChange[] | null, source: ChangeSource) =>
    gridEvents.current.onChange(changes, source), [])

  /** Stable handler for grid selection; passes it to the latest onSelection. */
  const onGridSelection = useCallback((position: CellPosition) => gridEvents.current.onSelection(position), [])

  const sessionId = session?.id ?? null
  // the insert or delete reply has the saved formatting at its new places, so this sheet's
  // local formatting (kept by old position) is dropped once it's done
  const onChangeLines = useCallback(async (change: LineChange, axis: 'row' | 'col', start: number, count: number) => {
    if (!sessionId) return
    await workbook.changeLines(sessionId, change, axis, start, count)
  }, [workbook, sessionId])
  const isChoosing = workspace.isChoosing
  const blocked = Boolean(session && workspace.deletionErrors[session.id])
  const ready = Boolean(data || session?.capacity)
  const toolbarDisabled = isChoosing || !ready || workspace.creating || workspace.mutating || blocked
  const dialogSheet = workspace.sheets.find(item => item.id === deleteId)
  const activeSheet = workspace.sheets.find(item => item.id === workspace.activeId) ?? null

  /**
   * Opens the delete dialog for a worksheet.
   *
   * @param id the worksheet to delete
   */
  const openDelete = (id: string) => {
    setDeleteError('')
    setDeleteId(id)
  }

  /**
   * Leaves the current sheet view safely.
   * does nothing while a worksheet change is running,
   * and finishes any open cell edit first
   *
   * @param action what to do after, e.g. switch sheet
   */
  const navigate = (action: () => void) => {
    if (workspace.creating || workspace.mutating) return
    gridRef.current?.commitEdit()
    capacityRef.current?.commitEdit()
    tableRef.current?.commitEdit()
    action()
  }

  /**
   * The grid the toolbar acts on.
   *
   * @returns the capacity grid or From Jira table on those sheets, otherwise the cell grid
   */
  const activeGrid = () => {
    if (session?.capacity) return capacityRef.current
    if (table) return tableRef.current
    return gridRef.current
  }

  /**
   * Downloads the open sheet as CSV or PDF.
   * a failed export shows an error above the grid
   *
   * @param format csv or pdf
   */
  const exportSheet = async (format: ExportFormat) => {
    const grid = table ? tableRef.current : gridRef.current
    if (!grid?.isReady()) return
    grid.commitEdit()
    const name = activeSheet?.name ?? 'worksheet'
    try {
      if (format === 'csv') downloadCsv(grid.getData(), name)
      else await downloadPdf(grid.getData(), name, cellFormatting)
      setExportError('')
    } catch (error) {
      setExportError(`Couldn't export ${format.toUpperCase()}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** Closes the worksheet chooser and moves focus back to the sheet tab. */
  const openSheet = () => {
    navigate(workbook.closeChooser)
    sheetButtonRef.current?.focus({ preventScroll: true })
  }

  /**
   * A saved cell, for the toolbar's lookups.
   *
   * @param position the selected cell, or null
   * @returns the saved cell, or undefined if there isn't one
   */
  const findCell = (position: CellPosition | null) =>
    position && sheet.load.state === 'ready' && 'cells' in sheet.load
      ? sheet.load.cells.find(c => c.rowIdx === position.rowIdx && c.colIdx === position.colIdx)
      : undefined

  /**
   * The font of a cell, for the toolbar's font menu.
   *
   * @param position the selected cell, or null
   * @returns its font, or undefined if it has none
   */
  const findSelectedFont = (position: CellPosition | null) => {
    // From Jira and capacity grids keep their own formatting
    if (position && (session?.capacity || table)) return currentFormatting(position).fontFamily
    return findCell(position)?.fontFamily
  }

  /**
   * The font size of a cell, for the toolbar's size picker.
   *
   * @param position the selected cell, or null
   * @returns its size, or undefined if it has none
   */
  const findSelectedSize = (position: CellPosition | null) => {
    if (position && (session?.capacity || table)) return currentFormatting(position).fontSize
    return findCell(position)?.fontSize
  }

  /**
   * The shown alignment of a cell, for the toolbar's align button.
   * reads the shown formatting, so it updates before the save finishes
   *
   * @param position the selected cell, or null
   * @returns its alignment, or null
   */
  const findSelectedAlign =(position: CellPosition | null) => {
    if (!position) return null
    return currentFormatting(position).hAlign
  }

  const selection = session?.selection ?? null
  const formulaBarContent = getFormulaBarCell(selection, capacitySnapshot, tableSnapshot, sheet.cells)

  /**
   * Saves a formula bar edit the same way as typing in the cell,
   * so it gets the same undo step and save.
   *
   * @param position the cell the edit started on
   * @param text the new text
   */
  const commitFormulaBar = (position: CellPosition, text: string) => {
    // Sprint Capacity and From Jira save from their grid's own edits, so write it in as one
    if (session?.capacity) {
      capacityRef.current?.editCell(position, text)
      return
    }
    if (table) {
      tableRef.current?.writeCell(position, text, 'edit')
      return
    }
    const oldText = sheet.cells?.snapshot(position)?.display ?? ''
    const change: CellChange = [position.rowIdx, position.colIdx, oldText, text]
    sheet.enqueue(changesToInputs([change], 'edit'))
  }

  // a capacity sheet's sprint, for the header badges
  let sprintText = ''
  if (sheet.load.state === 'capacity-ready') sprintText = sprintLabel(sheet.load.template.config)

  /**
   * The toolbar's Jira query control for the open sheet's kind.
   * From Jira gets its sheet filter, capacity sheets get none,
   * and other sheets get the per-cell query dialog
   *
   * @returns the control, or null for none
   */
  const renderQueryControl = () => {
    if (table && tableSnapshot) {
      return <SheetFilterControl key={session?.id} table={table} snapshot={tableSnapshot} />
    }
    if (session?.capacity) return null
    return (
      <CellQueryDialog
        key={session?.id ?? 'empty'}
        value={query.filter}
        onChange={query.handleFilterChange}
        jql={query.jql}
        onJqlChange={query.handleJqlChange}
        onRunJql={query.handleRunJql}
        isApplying={query.filterResult?.state === 'loading'}
        onApply={query.handleApplyFilter}
      />
    )
  }

  return (
    <>
      <WorkbookHeader
        label={<SheetBadges sheetType={activeSheet?.type ?? null} sprintText={sprintText} isChoosing={isChoosing} />}
        hasWorksheet={workspace.sheets.length > 0}
        isRefreshing={table ? tableSnapshot?.busy === 'refresh' : sync.isRefreshing}
        onRefresh={table
          ? () => {
              tableRef.current?.commitEdit()
              void table.refresh()
            }
          : () => {
              capacityRef.current?.commitEdit()
              return sync.refresh()
            }
        }
        onExport={format => void exportSheet(format)}
        isDisabled={toolbarDisabled}
        refreshMessage={refreshMessage}
        refreshFailed={refreshFailed}
        visit={session?.visit ?? null}
        status={
          <WorkbookMessages
            listState={workspace.state}
            listError={workspace.error}
            onRetryList={workbook.retryList}
            sheetStatus={
              <SheetStatus
                load={sheet.load}
                saveStatus={sheet.saveStatus}
                hasDraft={hasDraft}
                retryLoad={sheet.retryLoad}
                retrySave={blocked ? () => {} : sheet.retrySave}
                filterLoading={table ? tableSnapshot?.busy === 'filter' : query.filterResult?.state === 'loading'}
                filterError={query.filterResult?.state === 'error' ? query.filterResult.message : null}
              />
            }
            createError={workspace.createError}
            needsReconcile={workspace.needsReconcile}
            onReconcile={workbook.reconcile}
            creating={workspace.creating}
            mutating={workspace.mutating}
            deletionErrors={workspace.deletionErrors}
            sheets={workspace.sheets}
            onRetryDelete={openDelete}
            exportError={exportError}
            onDismissExportError={() => setExportError('')}
            formatError={formatError}
            onDismissFormatError={() => setFormatError('')}
          />
        } />
      <div className={styles.workbook}>
        <div className={toolbarDisabled ? styles.inactiveToolbar : undefined}
          ref={element => { if (element) element.inert = toolbarDisabled }}>
          <SpreadsheetToolbar
            selectedCell={selectedCellRef}
            onToggleFormatting={toggleFormatting}
            onSetFillColor={setFillColor}
            onSetAlign={setAlign}
            onSetBorder={setBorder}
            onCopy={() => activeGrid()?.copy()}
            onPaste={() => void activeGrid()?.paste()}
            onAutoSum={autoSum}
            onUndo={() => activeGrid()?.undo()}
            onRedo={() => activeGrid()?.redo()}
            selectedFont={findSelectedFont}
            selectedSize={findSelectedSize}
            selectedAlign={findSelectedAlign}
            queryControl={renderQueryControl()}
          />
          {(capacitySnapshot || tableSnapshot || sheet.cells) && <FormulaBar key={session?.id} position={selection}
            text={formulaBarContent.text} isReadOnly={formulaBarContent.isReadOnly} onCommit={commitFormulaBar} />}
        </div>
        <div id="worksheet-content" className={styles.content}>
          <div
            className={`${styles.grid} ${isChoosing ? styles.coveredGrid : ''}`}
            aria-hidden={isChoosing}
            ref={element => {
              if (element) element.inert = isChoosing || blocked || workspace.mutating
            }}
          >
            {session && table && tableSnapshot && sheet.load.state === 'ready' && (
              <JiraTableGrid
                key={session.id}
                ref={tableRef}
                table={table}
                data={tableSnapshot.data}
                rows={tableSnapshot.rows}
                customColumns={tableSnapshot.customColumns}
                selectedCell={session.selection}
                onSelection={onGridSelection}
              />
            )}

            {data && session && !table && sheet.load.state === 'ready' && (
              <SpreadsheetGrid
                key={session.id}
                ref={gridRef}
                data={data}
                cellFormatting={cellFormatting}
                cells={sheet.cells}
                selectedCell={session.selection}
                onChange={onGridChange}
                onSelection={onGridSelection}
                onChangeLines={onChangeLines}
                isLocked={session.changingLines}
              />
            )}

            {session?.capacity && (
              <CapacityGrid
                key={session.id}
                ref={capacityRef}
                capacity={session.capacity}
                selectedCell={session.selection}
                onSelection={position => {
                  selectedCellRef.current = position
                  workbook.selectCell(session.id, position)
                }}
              />
            )}
          </div>

          {workspace.state === 'ready' && isChoosing && (
            <WorksheetChooser
              onBack={activeSheet ? openSheet : undefined}
              onCreateBlank={workbook.createBlank}
              onCreateSprint={workbook.createSprint}
              onCreateFromJira={workbook.createFromJira}
              onImportCsv={file => void workbook.importCsvFile(file)}
              isPending={workspace.creating || workspace.mutating}
              creationBlocked={workspace.needsReconcile}
            />
          )}
        </div>
        {workspace.sheets.length > 0 && <WorksheetTabs sheet={activeSheet} worksheets={workspace.sheets}
          isChoosing={isChoosing} isDisabled={workspace.creating || workspace.mutating} onOpenSheet={openSheet}
          onAdd={() => navigate(workbook.openChooser)} onSelectSheet={id => navigate(() => workbook.select(id))}
          onCommitRename={workbook.rename} onDeleteSheet={openDelete}
          sheetButtonRef={sheetButtonRef} />}
        {dialogSheet && <WorksheetActionsDialog sheet={dialogSheet} returnFocusRef={sheetButtonRef}
          isPending={workspace.mutating} error={deleteError || workspace.deletionErrors[dialogSheet.id]}
          onClose={() => setDeleteId(null)} onDelete={async id => {
            gridRef.current?.commitEdit()
            capacityRef.current?.commitEdit()
            tableRef.current?.commitEdit()
            const deleted = await workbook.delete(id)
            if (!deleted) setDeleteError(workbook.getSnapshot().deletionErrors[id] || 'Save changes successfully before deleting. Cancel and use the worksheet’s save retry or correction controls.')
            return deleted
          }} />}
      </div>
    </>
  )
}
