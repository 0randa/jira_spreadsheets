import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CellChange, ChangeSource } from 'handsontable'
import Button from '@atlaskit/button/default/button'
import { cellKey } from '@/features/grid/types'
import type { CellInput } from '@/features/grid/types'
import { downloadCsv, downloadPdf } from '@/features/import-export/exportSheet'
import type { ExportFormat } from '@/features/import-export/exportSheet'
import type { CellFormatting, CellPosition, SpreadsheetGridHandle } from '@/features/grid/types'
import { useSheet } from '@/features/grid/useSheet'
import { useSheetSync } from '@/features/grid/useSheetSync'
import { useUnsavedChangesWarning } from '@/features/grid/useUnsavedChangesWarning'
import { useCellQuery } from '@/features/jira-query/useCellQuery'
import { SpreadsheetGrid } from '@/features/grid/SpreadsheetGrid'
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'
import { SpreadsheetToolbar } from '@/features/toolbar/SpreadsheetToolbar'
import { JiraTableGrid } from '@/features/jira-table/JiraTableGrid'
import { SheetFilterControl } from '@/features/jira-table/SheetFilterControl'
import { useTable } from '@/features/jira-table/tableState'
import { SheetStatus } from './SheetStatus'
import { WorksheetChooser } from './WorksheetChooser'
import { WorksheetActionsDialog } from './WorksheetActionsDialog'
import { WorksheetTabs } from './WorksheetTabs'
import { WorkbookHeader } from './WorkbookHeader'
import { useWorkbook } from './useWorkbook'
import type { LineChange } from './workbookState'
import styles from './WorkbookShell.module.css'
import { CapacityGrid, type CapacityGridHandle } from '@/features/capacity/capacityGrid'
import { saveCells } from '@/api/cells'


const noSubscribe = () => () => {}
const noSnapshot = () => null

export function WorkbookShell() {
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [exportError, setExportError] = useState('')
  const [formatError, setFormatError] = useState('')
  const [formatOverridesBySheet, setFormatOverridesBySheet] = useState<
    Record<string, Map<string, CellFormatting>>
  >({})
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
  const selectedCellRef = useRef<CellPosition | null>(null)
  useEffect(() => { selectedCellRef.current = session?.selection ?? null }, [session])
  const sheetButtonRef = useRef<HTMLButtonElement>(null)
  const data = sheet.load.state === 'ready' && 'grid' in sheet.load
    ? sheet.load.grid
    : null

  const cellFormatting = useMemo(() => {
    const formatting = new Map<string, CellFormatting>()

    if (sheet.load.state === 'ready' && 'cells' in sheet.load) {
      for (const cell of sheet.load.cells) {
        formatting.set(cellKey(cell.rowIdx, cell.colIdx), {
          isBold: cell.isBold,
          isItalic: cell.isItalic,
          isStrikethrough: cell.isStrikethrough,
          fontFamily: cell.fontFamily ?? 'Arial',
          fontSize: cell.fontSize,
          fontColor: cell.fontColor
        })
      }
    }

    for (const [key, value] of formatOverridesBySheet[session?.id ?? ''] ?? []) {
      formatting.set(key, value)
    }

    return formatting
  }, [sheet.load, session?.id, formatOverridesBySheet])
  
  const toggleFormatting = (
    position: CellPosition,
    property: keyof CellFormatting,
    font: string | null,
    fontSize: number | null,
    fontColor: string | null,
  ) => {
    if (!session || table) return

    // Capacity sheets have their own formatting implementation.
    if (session.capacity) {
      capacityRef.current?.toggleFormat(position, property, font, fontSize, fontColor)
      return
    }

    const key = cellKey(position.rowIdx, position.colIdx)

    if (sheet.load.state === 'ready' && 'cells' in sheet.load) {
      const cell = sheet.load.cells.find(
        cell => cell.rowIdx === position.rowIdx && cell.colIdx === position.colIdx,
      )

      const current = cellFormatting.get(key) ?? {
        isBold: cell?.isBold ?? false,
        isItalic: cell?.isItalic ?? false,
        isStrikethrough: cell?.isStrikethrough ?? false,
        fontFamily: cell?.fontFamily ?? 'Arial',
        fontSize: cell?.fontSize ?? null,
        fontColor: cell?.fontColor ?? null,
      }

      let next: CellFormatting

      if (property === 'fontFamily') {
        next = { ...current, [property]: font }
      } else if (property === 'fontSize') {
        next = { ...current, [property]: fontSize }
      } else if (property === 'fontColor') {
        next = { ...current, [property]: fontColor }
      } else {
        next = { ...current, [property]: !current[property] }
      }

      let input: CellInput

      switch (property) {
        case 'fontFamily':
          input = { rowIdx: position.rowIdx, colIdx: position.colIdx, fontFamily: next.fontFamily ?? null }
          break
        case 'fontSize':
          input = { rowIdx: position.rowIdx, colIdx: position.colIdx, fontSize: next.fontSize ?? null }
          break
        case 'fontColor':
          input = { rowIdx: position.rowIdx, colIdx: position.colIdx, fontColor: next.fontColor ?? null }
          break
        case 'isBold':
        case 'isItalic':
        case 'isStrikethrough':
          input = { rowIdx: position.rowIdx, colIdx: position.colIdx, [property]: next[property] }
          break
      }

      setFormatOverridesBySheet(previous => {
        const sheetOverrides = new Map(previous[session.id] ?? [])
        sheetOverrides.set(key, next)
        return { ...previous, [session.id]: sheetOverrides }
      })

      void saveCells(session.id, [input])
        .then(response => {
          const failures = response.results.filter(result => !result.ok)
          setFormatError(
            failures.length > 0
              ? `Couldn't save formatting: ${failures.map(result => result.error).join('; ')}`
              : '',
          )
        })
        .catch(error => {
          setFormatError(
            `Couldn't save formatting: ${error instanceof Error ? error.message : String(error)}`,
          )
        })
    }
  }

  const sync = useSheetSync(session?.id ?? null, data, gridRef, sheet.cells, session?.sync)
  const query = useCellQuery(gridRef, selectedCellRef, sheet.cells, session?.query)
  const syncMessage = table
    ? tableSnapshot?.message ?? ''
    : session?.capacity
      ? capacitySnapshot?.notice ?? ''
      : sync.refreshMessage ?? ''
  // a failed row or column delete is shown first, in the same slot
  const refreshMessage = session?.lineError || syncMessage

  const refreshFailed = table
    ? Boolean(tableSnapshot?.message)
    : /fail|couldn.t|error/i.test(refreshMessage)
    
  // the grid is memoised, so hand it stable callbacks that call the latest handlers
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
  const onGridChange = useCallback((changes: CellChange[] | null, source: ChangeSource) =>
    gridEvents.current.onChange(changes, source), [])
  const onGridSelection = useCallback((position: CellPosition) => gridEvents.current.onSelection(position), [])
  const sessionId = session?.id ?? null
  // the insert or delete reply has the saved formatting at its new places, so this sheet's
  // local formatting (kept by old position) is dropped once it's done
  const onChangeLines = useCallback(async (change: LineChange, axis: 'row' | 'col', start: number, count: number) => {
    if (!sessionId) return
    await workbook.changeLines(sessionId, change, axis, start, count)
    setFormatOverridesBySheet(previous => ({ ...previous, [sessionId]: new Map() }))
  }, [workbook, sessionId])
  const isChoosing = workspace.isChoosing
  const blocked = Boolean(session && workspace.deletionErrors[session.id])
  const ready = Boolean(data || session?.capacity)
  const toolbarDisabled = isChoosing || !ready || workspace.creating || workspace.mutating || blocked
  const dialogSheet = workspace.sheets.find(item => item.id === deleteId)
  const openDelete = (id: string) => {
    setDeleteError('')
    setDeleteId(id)
  }
  const activeSheet = workspace.sheets.find(item => item.id === workspace.activeId) ?? null
  const navigate = (action: () => void) => {
    if (workspace.creating || workspace.mutating) return
    gridRef.current?.commitEdit()
    capacityRef.current?.commitEdit()
    action()
  }
  const activeGrid = () => (session?.capacity ? capacityRef.current : gridRef.current)
  const exportSheet = async (format: ExportFormat) => {
    const grid = gridRef.current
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
  const openSheet = () => {
    navigate(workbook.closeChooser)
    sheetButtonRef.current?.focus({ preventScroll: true })
  }

  const findCell = (position: CellPosition | null) =>
    position && sheet.load.state === 'ready' && 'cells' in sheet.load
      ? sheet.load.cells.find(c => c.rowIdx === position.rowIdx && c.colIdx === position.colIdx)
      : undefined
  const findSelectedFont = (position: CellPosition | null) =>
    session?.capacity ? capacityRef.current?.getFormat(position)?.fontFamily : findCell(position)?.fontFamily
  const findSelectedSize = (position: CellPosition | null) =>
    session?.capacity ? capacityRef.current?.getFormat(position)?.fontSize : findCell(position)?.fontSize

  return (
    <>
      <WorkbookHeader
        hasWorksheet={workspace.sheets.length > 0}
        isRefreshing={table ? tableSnapshot?.busy === 'refresh' : sync.isRefreshing}
        onRefresh={table
          ? () => {
              gridRef.current?.commitEdit()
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
        status={<>
          {workspace.state === 'loading' && <div className={styles.sheetMessage} role="status">Loading worksheets…</div>}
          {workspace.state === 'error' && <div className={styles.sheetMessage} role="alert">
            Couldn't load worksheets: {workspace.error}
            <Button appearance="subtle" onClick={workbook.retryList}>Retry</Button>
          </div>}
          <SheetStatus
            load={sheet.load}
            saveStatus={sheet.saveStatus}
            hasDraft={hasDraft}
            retryLoad={sheet.retryLoad}
            retrySave={blocked ? () => {} : sheet.retrySave}
            filterLoading={table ? tableSnapshot?.busy === 'filter' : query.filterResult?.state === 'loading'}
            filterError={query.filterResult?.state === 'error' ? query.filterResult.message : null}
          />
          {sessions.filter(item => item.id !== session?.id && (item.saveStatus.error || item.query?.getSnapshot().filterResult?.state === 'error' || item.sync?.getSnapshot().refreshMessage || item.table?.getSnapshot().message)).map(item => {
            const name = workspace.sheets.find(tab => tab.id === item.id)?.name ?? item.id
            return <div key={item.id} className={`${styles.sheetMessage} ${styles.error}`} role="alert">
              {name}: {item.saveStatus.error ? 'Changes not saved.' : 'A Jira operation failed.'}
              <Button appearance="subtle" isDisabled={workspace.creating || workspace.mutating}
                onClick={() => navigate(() => workbook.select(item.id))}>Open {name}</Button>
            </div>
          })}
          {workspace.createError && <div className={styles.sheetMessage} role="alert">
            {workspace.createError}
            {workspace.needsReconcile && <Button appearance="subtle" isDisabled={workspace.creating || workspace.mutating}
              onClick={workbook.reconcile}>Reload worksheet list</Button>}
          </div>}
          {Object.entries(workspace.deletionErrors).map(([id, error]) => <div key={id} role="alert" className={styles.sheetMessage}>
            {workspace.sheets.find(item => item.id === id)?.name}: {error}
            <Button appearance="subtle" isDisabled={workspace.mutating} onClick={() => openDelete(id)}>Retry deletion</Button>
          </div>)}
          {exportError && <div className={`${styles.sheetMessage} ${styles.error}`} role="alert">
            {exportError}
            <Button appearance="subtle" onClick={() => setExportError('')}>Dismiss</Button>
          </div>}
          {formatError && <div className={`${styles.sheetMessage} ${styles.error}`} role="alert">
            {formatError}
            <Button appearance="subtle" onClick={() => setFormatError('')}>Dismiss</Button>
          </div>}
          {workspace.creating && <div className={styles.sheetMessage} role="status">Updating worksheet list…</div>}
        </>} />
      <div className={styles.workbook}>
        <div className={toolbarDisabled ? styles.inactiveToolbar : undefined}
          ref={element => { if (element) element.inert = toolbarDisabled }}>
          <SpreadsheetToolbar
            selectedCell={selectedCellRef}
            onToggleFormatting={toggleFormatting}
            onCopy={() => activeGrid()?.copy()}
            onPaste={() => void activeGrid()?.paste()}
            onUndo={() => activeGrid()?.undo()}
            onRedo={() => activeGrid()?.redo()}
            selectedFont={findSelectedFont}
            selectedSize={findSelectedSize}
            canFormat={!table}
            isCapacity={Boolean(session?.capacity)}
            queryControl={
              table && tableSnapshot
                ? <SheetFilterControl key={session?.id} table={table} snapshot={tableSnapshot} />
                : session?.capacity
                  ? null
                  : (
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
          />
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
                ref={gridRef}
                table={table}
                snapshot={tableSnapshot}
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
            const deleted = await workbook.delete(id)
            if (!deleted) setDeleteError(workbook.getSnapshot().deletionErrors[id] || 'Save changes successfully before deleting. Cancel and use the worksheet’s save retry or correction controls.')
            return deleted
          }} />}
      </div>
    </>
  )
}
