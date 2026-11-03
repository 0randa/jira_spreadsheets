import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Button from '@atlaskit/button/default/button'
import { cellKey } from '@/features/grid/types'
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
import { SheetStatus } from './SheetStatus'
import { WorksheetChooser } from './WorksheetChooser'
import { WorksheetActionsDialog } from './WorksheetActionsDialog'
import { WorksheetTabs } from './WorksheetTabs'
import { WorkbookHeader } from './WorkbookHeader'
import { useWorkbook } from './useWorkbook'
import styles from './WorkbookShell.module.css'
import { CapacityGrid, type CapacityGridHandle } from '@/features/capacity/capacityGrid'
import { saveCells } from '@/api/cells'


const noSubscribe = () => () => {}
const noSnapshot = () => null

export function WorkbookShell() {
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [exportError, setExportError] = useState('')
  const [formatOverridesBySheet, setFormatOverridesBySheet] = useState<
    Record<string, Map<string, CellFormatting>>
  >({})
  const { workbook, session, sessions, ...workspace } = useWorkbook()
  useSyncExternalStore(session?.capacity?.subscribe ?? noSubscribe, session?.capacity?.getSnapshot ?? noSnapshot)
  const sheet = useSheet(session, workbook)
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
        })
      }
    }

    for (const [key, value] of formatOverridesBySheet[session?.id ?? ''] ?? []) {
      formatting.set(key, value)
    }

    return formatting
  }, [sheet.load, session?.id, formatOverridesBySheet])
  
  const toggleFormatting = (position: CellPosition, property: keyof CellFormatting, font: string | null, fontSize: number | null) => {
    if (!session) return
    if (session.capacity) {
      capacityRef.current?.toggleFormat(position, property, font, fontSize)
      return
    }
    const key = cellKey(position.rowIdx, position.colIdx)

    if (sheet.load.state === 'ready' && 'cells' in sheet.load) {
      const cells = sheet.load.cells;
      const cell = cells.find(cell => cell.rowIdx == position.rowIdx && cell.colIdx == position.colIdx);
      // let current;

      const current = cellFormatting.get(key) ?? { isBold: false, isItalic: false, isStrikethrough: false, fontFamily: cell?.fontFamily, fontSize: cell?.fontSize }
      
      let next: CellFormatting;
      if (property === 'fontFamily') {
        next = { ...current, [property]: font }
      } else if (property === 'fontSize') {
        next = { ...current, [property]: fontSize }
      } else {
        next = { ...current, [property]: !current[property] }
      }
      
      // manages immediate update on the frontend
      setFormatOverridesBySheet(previous => {
        const sheetOverrides = new Map(previous[session.id] ?? [])
        sheetOverrides.set(key, next)
        return { ...previous, [session.id]: sheetOverrides }
      })

      // manages saving the cell to the backend to persist across reloads
      if (cell) cell.isBold = Boolean(next.isBold);
      if (cell) cell.isItalic = Boolean(next.isItalic);
      if (cell) cell.isStrikethrough = Boolean(next.isStrikethrough);
      if (cell) cell.fontFamily = next.fontFamily;
      if (cell) cell.fontSize = next.fontSize ?? null;

      const updatedCells = cells.map(c =>
        c.rowIdx === cell?.rowIdx && c.colIdx === cell?.colIdx ? cell : c
      )

      saveCells(session.id, updatedCells);
    }
  }
  const sync = useSheetSync(session?.id ?? null, data, gridRef, sheet.cells, session?.sync)
  const query = useCellQuery(gridRef, selectedCellRef, sheet.cells, session?.query)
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

  const findSelectedFont = (position: CellPosition | null) => {
    if (session?.capacity) return capacityRef.current?.getFormat(position)?.fontFamily  
    if (sheet.load.state === 'ready') {
      const cells = sheet.load.cells;
      const cell = cells.find(cell => cell.rowIdx == position?.rowIdx && cell.colIdx == position?.colIdx);
      return cell?.fontFamily;
    }
  }

  const findSelectedSize = (position: CellPosition | null) => {
    if (session?.capacity) return capacityRef.current?.getFormat(position)?.fontSize 
    if (sheet.load.state === 'ready') {
      const cells = sheet.load.cells;
      const cell = cells.find(cell => cell.rowIdx == position?.rowIdx && cell.colIdx == position?.colIdx);
      return cell?.fontSize;
    }
  }

  return (
    <>
      <WorkbookHeader hasWorksheet={workspace.sheets.length > 0}
        isRefreshing={sync.isRefreshing} 
        onRefresh={() => { capacityRef.current?.commitEdit(); return sync.refresh() }}
        onExport={format => void exportSheet(format)}
        isDisabled={toolbarDisabled}
        status={<>
          {workspace.state === 'loading' && <div className={styles.sheetMessage} role="status">Loading worksheets…</div>}
          {workspace.state === 'error' && <div className={styles.sheetMessage} role="alert">
            Couldn't load worksheets: {workspace.error}
            <Button appearance="subtle" onClick={workbook.retryList}>Retry</Button>
          </div>}
          <SheetStatus load={sheet.load} saveStatus={sheet.saveStatus} hasDraft={hasDraft}
            retryLoad={sheet.retryLoad} retrySave={blocked ? () => {} : sheet.retrySave} refreshMessage={sync.refreshMessage}
            filterLoading={query.filterResult?.state === 'loading'}
            filterError={query.filterResult?.state === 'error' ? query.filterResult.message : query.rawError} />
          {sessions.filter(item => item.id !== session?.id && (item.saveStatus.error || item.query?.getSnapshot().filterResult?.state === 'error' || item.query?.getSnapshot().rawError || item.sync?.getSnapshot().refreshMessage)).map(item => {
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
              queryControl={
                session?.capacity
                  ? null
                  : (
                    <CellQueryDialog
                      key={session?.id ?? 'empty'}
                      value={query.filter}
                      onChange={query.handleFilterChange}
                      onRunJql={query.handleRunJql}
                      isApplying={query.filterResult?.state === 'loading'}
                      onApply={query.handleApplyFilter}
                    />
                  )
              }
          />
        </div>
        <div id="worksheet-content" className={styles.content}>
          <div className={`${styles.grid} ${isChoosing ? styles.coveredGrid : ''}`} aria-hidden={isChoosing}
            ref={element => { if (element) element.inert = isChoosing || blocked || workspace.mutating }}>
            {data && session && sheet.load.state === 'ready' && <SpreadsheetGrid 
              key={session.id} 
              ref={gridRef} 
              data={data} 
              cellFormatting={cellFormatting} 
              cells={sheet.cells}
              selectedCell={session.selection} 
              onChange={sheet.onAfterChange}
              onSelection={position => {
                selectedCellRef.current = position
                workbook.selectCell(session.id, position)
              }} 
            />}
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
          {
          workspace.state === 'ready' && isChoosing && 
          <WorksheetChooser
            onBack={activeSheet ? openSheet : undefined} 
            onCreateBlank={workbook.createBlank} 
            onCreateSprint={workbook.createSprint}
            isPending={workspace.creating || workspace.mutating} 
            creationBlocked={workspace.needsReconcile} 
          />
          }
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
            const deleted = await workbook.delete(id)
            if (!deleted) setDeleteError(workbook.getSnapshot().deletionErrors[id] || 'Save changes successfully before deleting. Cancel and use the worksheet’s save retry or correction controls.')
            return deleted
          }} />}
      </div>
    </>
  )
}
