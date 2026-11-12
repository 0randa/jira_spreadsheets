import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CellChange, ChangeSource } from 'handsontable'
import Button from '@atlaskit/button/default/button'
import { cellKey } from '@/features/grid/types'
import type { CellInput } from '@/features/grid/types'
import { downloadCsv, downloadPdf } from '@/features/import-export/exportSheet'
import type { ExportFormat } from '@/features/import-export/exportSheet'
import type { BorderLines, CellBorders, CellFormatting, CellPosition, FontProperty, HAlign, SpreadsheetGridHandle } from '@/features/grid/types'
import { useSheet } from '@/features/grid/useSheet'
import { useSheetSync } from '@/features/grid/useSheetSync'
import { useUnsavedChangesWarning } from '@/features/grid/useUnsavedChangesWarning'
import { useCellQuery } from '@/features/jira-query/useCellQuery'
import { SpreadsheetGrid } from '@/features/grid/SpreadsheetGrid'
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'
import { SpreadsheetToolbar } from '@/features/toolbar/SpreadsheetToolbar'
import { FormulaBar } from '@/features/toolbar/FormulaBar'
import { changesToInputs } from '@/features/grid/grid'
import { JiraTableGrid } from '@/features/jira-table/JiraTableGrid'
import { SheetFilterControl } from '@/features/jira-table/SheetFilterControl'
import { useTable } from '@/features/jira-table/tableState'
import { SheetStatus } from './SheetStatus'
import { WorksheetChooser } from './WorksheetChooser'
import { WorksheetActionsDialog } from './WorksheetActionsDialog'
import { WorksheetTabs } from './WorksheetTabs'
import { WorkbookHeader } from './WorkbookHeader'
import { useWorkbook } from './useWorkbook'
import styles from './WorkbookShell.module.css'
import { CapacityGrid, type CapacityGridHandle } from '@/features/capacity/capacityGrid'
import { saveCells } from '@/api/cells'

// every border the toolbar adds is this grey, which shows in both themes
const borderColour = '#8590A2'
const borderSides = ['top', 'right', 'bottom', 'left'] as const

// stand-ins for sheets with no capacity store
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
          fontColor: cell.fontColor,
          fillColor: cell.fillColor,
          hAlign: cell.hAlign,
          borders: cell.borders,
        })
      }
    }

    for (const [key, value] of formatOverridesBySheet[session?.id ?? ''] ?? []) {
      formatting.set(key, value)
    }

    return formatting
  }, [sheet.load, session?.id, formatOverridesBySheet])
  
  // the cell's formatting as shown now, or its saved values if it has none yet
  const currentFormatting = (position: CellPosition): CellFormatting => {
    const shown = cellFormatting.get(cellKey(position.rowIdx, position.colIdx))
    if (shown) return shown

    const savedCells = sheet.load.state === 'ready' && 'cells' in sheet.load ? sheet.load.cells : []
    const cell = savedCells.find(cell => cell.rowIdx === position.rowIdx && cell.colIdx === position.colIdx)
    return {
      isBold: cell?.isBold ?? false,
      isItalic: cell?.isItalic ?? false,
      isStrikethrough: cell?.isStrikethrough ?? false,
      fontFamily: cell?.fontFamily ?? 'Arial',
      fontSize: cell?.fontSize ?? null,
      fontColor: cell?.fontColor ?? null,
      fillColor: cell?.fillColor ?? null,
      hAlign: cell?.hAlign ?? null,
      borders: cell?.borders ?? null,
    }
  }

  // shows the new formatting straight away, then saves it
  const saveFormatting = (sheetId: string, position: CellPosition, next: CellFormatting, input: CellInput) => {
    const key = cellKey(position.rowIdx, position.colIdx)
    setFormatOverridesBySheet(previous => {
      const sheetOverrides = new Map(previous[sheetId] ?? [])
      sheetOverrides.set(key, next)
      return { ...previous, [sheetId]: sheetOverrides }
    })

    void saveCells(sheetId, [input]).then(response => {
      const failures = response.results.filter(result => !result.ok)
      setFormatError(failures.length > 0
        ? `Couldn't save formatting: ${failures.map(result => result.error).join('; ')}`
        : '')
    }).catch(error => {
      setFormatError(`Couldn't save formatting: ${error instanceof Error ? error.message : String(error)}`)
    })
  }

  const toggleFormatting = (position: CellPosition, property: FontProperty, font: string | null, fontSize: number | null, fontColor: string | null) => {
    // From Jira can't save formatting yet; its format controls are greyed out
    if (!session || table) return

    // capacity sheets keep their formatting in the capacity grid
    if (session.capacity) {
      capacityRef.current?.toggleFormat(position, property, font, fontSize, fontColor)
      return
    }

    if (sheet.load.state === 'ready') {
      const current = currentFormatting(position)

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

      saveFormatting(session.id, position, next, input)
    }
  }

  // null clears the fill
  const setFillColor = (position: CellPosition, fillColor: string | null) => {
    // From Jira and capacity sheets have no cell formatting to save
    if (!session || table || session.capacity) return

    if (sheet.load.state === 'ready') {
      const next = { ...currentFormatting(position), fillColor: fillColor }
      const input: CellInput = { rowIdx: position.rowIdx, colIdx: position.colIdx, fillColor: fillColor }
      saveFormatting(session.id, position, next, input)
    }
  }

  const setAlign = (position: CellPosition, hAlign: HAlign) => {
    // From Jira and capacity sheets have no cell formatting to save
    if (!session || table || session.capacity) return

    if (sheet.load.state === 'ready') {
      const next = { ...currentFormatting(position), hAlign: hAlign }
      const input: CellInput = { rowIdx: position.rowIdx, colIdx: position.colIdx, hAlign: hAlign }
      saveFormatting(session.id, position, next, input)
    }
  }

  // null clears every side
  const setBorder = (position: CellPosition, lines: BorderLines | null) => {
    // From Jira and capacity sheets have no cell formatting to save
    if (!session || table || session.capacity) return

    if (sheet.load.state === 'ready') {
      const current = currentFormatting(position)

      let borders: CellBorders | null = null
      if (lines) {
        // keep the sides the cell already has, and draw the ones this option lists
        borders = { ...current.borders }
        for (const side of borderSides) {
          const style = lines[side]
          if (style) {
            borders[side] = { color: borderColour, style: style }
          }
        }
      }

      const next = { ...current, borders: borders }
      const input: CellInput = { rowIdx: position.rowIdx, colIdx: position.colIdx, borders: borders }
      saveFormatting(session.id, position, next, input)
    }
  }

  const sync = useSheetSync(session?.id ?? null, data, gridRef, sheet.cells, session?.sync)
  const query = useCellQuery(gridRef, selectedCellRef, sheet.cells, session?.query)
  const refreshMessage = table
    ? tableSnapshot?.message ?? ''
    : session?.capacity
      ? capacitySnapshot?.notice ?? ''
      : sync.refreshMessage ?? ''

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

  // reads the shown formatting, so the align button updates before the save finishes
  const findSelectedAlign = (position: CellPosition | null) => {
    if (!position) return null
    return currentFormatting(position).hAlign
  }

  // the formula bar shows the selected cell's text as written, e.g. =SUM(A1:A3)
  const selection = session?.selection ?? null
  let formulaBarText = ''
  if (selection) formulaBarText = sheet.cells?.snapshot(selection)?.display ?? ''

  // saves a formula bar edit the same way as typing in the cell, so it gets
  // the same undo step and save queue
  const commitFormulaBar = (position: CellPosition, text: string) => {
    const oldText = sheet.cells?.snapshot(position)?.display ?? ''
    const change: CellChange = [position.rowIdx, position.colIdx, oldText, text]
    sheet.enqueue(changesToInputs([change], 'edit'))
  }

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
            onSetFillColor={setFillColor}
            onSetAlign={setAlign}
            onSetBorder={setBorder}
            onCopy={() => activeGrid()?.copy()}
            onPaste={() => void activeGrid()?.paste()}
            onUndo={() => activeGrid()?.undo()}
            onRedo={() => activeGrid()?.redo()}
            selectedFont={findSelectedFont}
            selectedSize={findSelectedSize}
            selectedAlign={findSelectedAlign}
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
          {/* From Jira sheets edit through their own table, so they don't get the bar yet */}
          {!table && sheet.cells && <FormulaBar key={session?.id} position={selection}
            text={formulaBarText} onCommit={commitFormulaBar} />}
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
