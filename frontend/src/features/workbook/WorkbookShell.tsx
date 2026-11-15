import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CellChange, ChangeSource } from 'handsontable'
import Button from '@atlaskit/button/default/button'
import { cellKey } from '@/features/grid/types'
import type { CellInput } from '@/features/grid/types'
import { downloadCsv, downloadPdf } from '@/features/import-export/exportSheet'
import type { ExportFormat } from '@/features/import-export/exportSheet'
import type { BorderLines, CellBorders, CellFormatting, CellPosition, CellRange, FontProperty, HAlign, SpreadsheetGridHandle } from '@/features/grid/types'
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
import { JiraTableGrid } from '@/features/jira-table/JiraTableGrid'
import { SheetFilterControl } from '@/features/jira-table/SheetFilterControl'
import { useTable } from '@/features/jira-table/tableState'
import { formulaBarCell } from '@/features/jira-table/table'
import { formulaBarCell as capacityFormulaBarCell, sprintLabel } from '@/features/capacity/capacityCells'
import { SheetStatus } from './SheetStatus'
import { WorksheetChooser } from './WorksheetChooser'
import { WorksheetActionsDialog } from './WorksheetActionsDialog'
import { WorksheetTabs } from './WorksheetTabs'
import { WorkbookHeader } from './WorkbookHeader'
import { GridIcon, SprintIcon, WorkItemIcon } from './icons'
import { useWorkbook } from './useWorkbook'
import { cellsInRanges, isInRange, rangeBorders } from './rangeFormatting'
import type { LineChange } from './workbookState'
import styles from './WorkbookShell.module.css'
import { CapacityGrid, type CapacityGridHandle } from '@/features/capacity/capacityGrid'
import { saveCells } from '@/api/cells'
import type { SheetType } from '../../../../shared/api'

/**
 * Offsets to each neighbouring cell, and its side that touches this cell.
 * `as const` keeps `side` as 'top' | 'bottom' | ... instead of any string,
 * so it can index CellBorders
 */
const touchingSides = [
  { rowStep: -1, colStep: 0, side: 'bottom' },
  { rowStep: 1, colStep: 0, side: 'top' },
  { rowStep: 0, colStep: -1, side: 'right' },
  { rowStep: 0, colStep: 1, side: 'left' },
] as const

/**
 * One cell's new formatting, for saveFormatting.
 *
 * @property position the cell
 * @property next its full formatting, shown straight away
 * @property input just the changed field, sent to saveCells
 */
type FormatChange = { position: CellPosition; next: CellFormatting; input: CellInput }

/**
 * The header pill for each sheet type: its name, as on the chooser cards, and icon.
 * an imported CSV is just an editable grid once it's in, so it reads as Blank Grid
 */
const sheetTypePills: Record<SheetType, { name: string; Icon: typeof GridIcon }> = {
  blank: { name: 'Blank Grid', Icon: GridIcon },
  from_jira: { name: 'From Jira', Icon: WorkItemIcon },
  sprint_capacity: { name: 'Sprint Capacity Planning', Icon: SprintIcon },
  import_csv: { name: 'Blank Grid', Icon: GridIcon },
}

/** Subscribe stand-in for sheets with no capacity store; it never fires. */
const noSubscribe = () => () => {}

/** Snapshot stand-in for sheets with no capacity store. */
const noSnapshot = () => null

/**
 * The whole Spreadsheets tab.
 * owns the worksheet list, the open sheet, the toolbar and its formatting,
 * and the header messages
 *
 * @returns the header, toolbar, grid and worksheet tabs
 */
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

  /**
   * Every formatted cell's formatting, keyed by cellKey.
   * saved values first, then unsaved toolbar changes on top
   */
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

  /**
   * A cell's formatting as shown now.
   * cells with no formatting get the defaults
   *
   * @param position the cell
   * @returns its full formatting
   */
  const currentFormatting =(position: CellPosition): CellFormatting => {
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

  /**
   * Shows new formatting straight away, then saves it.
   * all the cells go in one saveCells call,
   * and a failed save shows an error above the grid
   *
   * @param sheetId the open worksheet
   * @param changes one entry per cell to change
   */
  const saveFormatting = (sheetId: string, changes: FormatChange[]) => {
    setFormatOverridesBySheet(previous => {
      const sheetOverrides = new Map(previous[sheetId] ?? [])
      for (const change of changes) {
        sheetOverrides.set(cellKey(change.position.rowIdx, change.position.colIdx), change.next)
      }
      return { ...previous, [sheetId]: sheetOverrides }
    })

    // success leaves any older error alone; only Dismiss clears it
    void saveCells(sheetId, changes.map(change => change.input)).then(response => {
      const failures = response.results.filter(result => !result.ok)
      if (failures.length === 0) return
      const failedKeys = new Set(failures.map(result => cellKey(result.rowIdx, result.colIdx)))
      const failedChanges = changes.filter(change =>
        failedKeys.has(cellKey(change.position.rowIdx, change.position.colIdx)))
      dropFormatting(sheetId, failedChanges)
      setFormatError(`Couldn't save formatting: ${failures.map(result => result.error).join('; ')}`)
    }).catch(error => {
      dropFormatting(sheetId, changes)
      setFormatError(`Couldn't save formatting: ${error instanceof Error ? error.message : String(error)}`)
    })
  }

  /**
   * Takes back formatting that didn't save, so those cells show their saved look again.
   * a cell that's been formatted again since keeps its newer formatting
   *
   * @param sheetId the worksheet the changes were for
   * @param failedChanges the changes that didn't save
   */
  const dropFormatting = (sheetId: string, failedChanges: FormatChange[]) => {
    setFormatOverridesBySheet(previous => {
      const sheetOverrides = new Map(previous[sheetId] ?? [])
      for (const change of failedChanges) {
        const key = cellKey(change.position.rowIdx, change.position.colIdx)
        if (sheetOverrides.get(key) === change.next) sheetOverrides.delete(key)
      }
      return { ...previous, [sheetId]: sheetOverrides }
    })
  }

  /**
   * The cells the toolbar formats: every selected block in the grid,
   * or just the active cell when the grid has no selection
   *
   * @param position the active cell
   * @returns the selected blocks
   */
  const selectedRanges = (position: CellPosition): CellRange[] => {
    const ranges = gridRef.current?.getSelectedRanges() ?? []
    if (ranges.length > 0) return ranges
    return [{ firstRow: position.rowIdx, lastRow: position.rowIdx, firstCol: position.colIdx, lastCol: position.colIdx }]
  }

  /**
   * Writes the toolbar Sum formula for the selection.
   * goes through commitFormulaBar so it saves and undoes like typing
   *
   * @param fn the function picked in the Sum menu
   */
  const autoSum = (fn: AutoSumFunction) => {
    const grid = gridRef.current
    if (!grid) return
    grid.commitEdit()
    const result = autoSumFormula(grid.getData(), grid.getSelectedRanges(), fn)
    if (!result) {
      setFormatError('Select a cell below or beside some numbers.')
      return
    }
    commitFormulaBar(result.position, result.formula)
  }

  /**
   * Changes one font setting on every selected cell from the toolbar.
   * bold, italic and strikethrough follow the active cell like Excel:
   * on there turns it off everywhere, off turns it on everywhere.
   * font, size and colour are set to the value given
   *
   * @param position the active cell
   * @param property which font setting to change
   * @param font the new font, only for fontFamily
   * @param fontSize the new size, only for fontSize
   * @param fontColor the new colour, only for fontColor
   */
  const toggleFormatting = (position: CellPosition, property: FontProperty, font: string | null, fontSize: number | null, fontColor: string | null) => {
    // From Jira can't save formatting yet; its format controls are greyed out
    if (!session || table) return

    // capacity sheets keep their formatting in the capacity grid, one cell at a time
    if (session.capacity) {
      capacityRef.current?.toggleFormat(position, property, font, fontSize, fontColor)
      return
    }

    if (sheet.load.state === 'ready') {
      // decided once from the active cell, so every cell ends up the same
      const isOn = property === 'isBold' || property === 'isItalic' || property === 'isStrikethrough'
        ? !currentFormatting(position)[property]
        : false

      const changes: FormatChange[] = []
      for (const cell of cellsInRanges(selectedRanges(position))) {
        const current = currentFormatting(cell)
        let next: CellFormatting
        let input: CellInput
        switch (property) {
          case 'fontFamily':
            next = { ...current, fontFamily: font }
            input = { ...cell, fontFamily: font }
            break
          case 'fontSize':
            next = { ...current, fontSize: fontSize }
            input = { ...cell, fontSize: fontSize }
            break
          case 'fontColor':
            next = { ...current, fontColor: fontColor }
            input = { ...cell, fontColor: fontColor }
            break
          case 'isBold':
          case 'isItalic':
          case 'isStrikethrough':
            next = { ...current, [property]: isOn }
            input = { ...cell, [property]: isOn }
            break
        }
        changes.push({ position: cell, next, input })
      }

      saveFormatting(session.id, changes)
    }
  }

  /**
   * Sets every selected cell's fill colour from the toolbar.
   *
   * @param position the active cell
   * @param fillColor a #RRGGBB colour, or null to clear the fill
   */
  const setFillColor =(position: CellPosition, fillColor: string | null) => {
    // From Jira and capacity sheets have no cell formatting to save
    if (!session || table || session.capacity) return

    if (sheet.load.state === 'ready') {
      const changes: FormatChange[] = []
      for (const cell of cellsInRanges(selectedRanges(position))) {
        const next = { ...currentFormatting(cell), fillColor: fillColor }
        changes.push({ position: cell, next, input: { ...cell, fillColor: fillColor } })
      }
      saveFormatting(session.id, changes)
    }
  }

  /**
   * Sets every selected cell's text alignment from the toolbar.
   *
   * @param position the active cell
   * @param hAlign left, center or right
   */
  const setAlign =(position: CellPosition, hAlign: HAlign) => {
    // From Jira and capacity sheets have no cell formatting to save
    if (!session || table || session.capacity) return

    if (sheet.load.state === 'ready') {
      const changes: FormatChange[] = []
      for (const cell of cellsInRanges(selectedRanges(position))) {
        const next = { ...currentFormatting(cell), hAlign: hAlign }
        changes.push({ position: cell, next, input: { ...cell, hAlign: hAlign } })
      }
      saveFormatting(session.id, changes)
    }
  }

  /**
   * Draws or clears borders on the selection from the toolbar, like Excel.
   * each option draws only the edges of the selected blocks it names,
   * sides it leaves out keep their line,
   * and No Border also clears the neighbours' lines along the blocks' outside
   *
   * @param position the active cell
   * @param lines the sides to draw and their style, or null for No Border
   * @param inside true for All Borders, which also draws the lines between cells
   */
  const setBorder =(position: CellPosition, lines: BorderLines | null, inside: boolean) => {
    // From Jira and capacity sheets have no cell formatting to save
    if (!session || table || session.capacity) return

    if (sheet.load.state === 'ready') {
      const ranges = selectedRanges(position)
      const changes: FormatChange[] = []
      // overlapping Ctrl-click blocks would change a cell twice; the first wins
      const changed = new Set<string>()

      for (const range of ranges) {
        for (const cell of cellsInRanges([range])) {
          const key = cellKey(cell.rowIdx, cell.colIdx)
          if (changed.has(key)) continue
          changed.add(key)

          const current = currentFormatting(cell)
          let borders: CellBorders | null = null
          if (lines) borders = rangeBorders(range, cell, current.borders, lines, inside)
          changes.push({ position: cell, next: { ...current, borders: borders }, input: { ...cell, borders: borders } })
        }
      }

      // a neighbour draws a shared edge inside its own cell, so No Border
      // also clears the lines that neighbours outside the selection draw along it
      if (!lines) {
        // a neighbour can touch the selection on two sides, so its sides are cleared together
        const neighbourChanges = new Map<string, FormatChange>()
        for (const cell of cellsInRanges(ranges)) {
          for (const neighbour of touchingSides) {
            const neighbourPosition = {
              rowIdx: cell.rowIdx + neighbour.rowStep,
              colIdx: cell.colIdx + neighbour.colStep,
            }
            const isSelected = ranges.some(range => isInRange(range, neighbourPosition))
            if (isSelected) continue
            const key = cellKey(neighbourPosition.rowIdx, neighbourPosition.colIdx)
            const neighbourFormatting = neighbourChanges.get(key)?.next ?? currentFormatting(neighbourPosition)
            // skips off-grid cells and neighbours with no line on this edge
            if (!neighbourFormatting.borders?.[neighbour.side]) continue

            const remaining: CellBorders = { ...neighbourFormatting.borders }
            delete remaining[neighbour.side]
            const neighbourBorders = Object.keys(remaining).length > 0 ? remaining : null
            neighbourChanges.set(key, {
              position: neighbourPosition,
              next: { ...neighbourFormatting, borders: neighbourBorders },
              input: { ...neighbourPosition, borders: neighbourBorders },
            })
          }
        }
        changes.push(...neighbourChanges.values())
      }

      saveFormatting(session.id, changes)
    }
  }

  const sync = useSheetSync(session?.id ?? null, data, gridRef, sheet.cells, session?.sync)
  const query = useCellQuery(gridRef, selectedCellRef, sheet.cells, session?.query)

  /** The refresh notice for the open sheet's kind. */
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
    setFormatOverridesBySheet(previous => ({ ...previous, [sessionId]: new Map() }))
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
    action()
  }

  /**
   * The grid the toolbar acts on.
   *
   * @returns the capacity grid on capacity sheets, otherwise the cell grid
   */
  const activeGrid = () => (session?.capacity ? capacityRef.current : gridRef.current)

  /**
   * Downloads the open sheet as CSV or PDF.
   * a failed export shows an error above the grid
   *
   * @param format csv or pdf
   */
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
  const findSelectedFont = (position: CellPosition | null) =>
    session?.capacity ? capacityRef.current?.getFormat(position)?.fontFamily : findCell(position)?.fontFamily

  /**
   * The font size of a cell, for the toolbar's size picker.
   *
   * @param position the selected cell, or null
   * @returns its size, or undefined if it has none
   */
  const findSelectedSize = (position: CellPosition | null) =>
    session?.capacity ? capacityRef.current?.getFormat(position)?.fontSize : findCell(position)?.fontSize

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

  // the formula bar shows the selected cell's text as written, e.g. =SUM(A1:A3)
  const selection = session?.selection ?? null
  let formulaBarText = ''
  let isFormulaBarReadOnly = false
  if (selection && capacitySnapshot) {
    const cell = capacityFormulaBarCell(capacitySnapshot.rows, capacitySnapshot.customColumns, selection)
    formulaBarText = cell.text
    isFormulaBarReadOnly = cell.isReadOnly
  } else if (selection && tableSnapshot) {
    const cell = formulaBarCell(tableSnapshot.data, selection)
    formulaBarText = cell.text
    isFormulaBarReadOnly = cell.isReadOnly
  } else if (selection) {
    formulaBarText = sheet.cells?.snapshot(selection)?.display ?? ''
  }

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
      gridRef.current?.writeCell(position, text, 'edit')
      return
    }
    const oldText = sheet.cells?.snapshot(position)?.display ?? ''
    const change: CellChange = [position.rowIdx, position.colIdx, oldText, text]
    sheet.enqueue(changesToInputs([change], 'edit'))
  }

  // next to the title: what kind of sheet this is, and for capacity sheets their sprint
  // the chooser isn't a sheet yet, so it gets no pills even though the old tab stays active underneath
  let sprintText = ''
  if (!isChoosing && sheet.load.state === 'capacity-ready') sprintText = sprintLabel(sheet.load.template.config)
  const typePill = activeSheet && !isChoosing ? sheetTypePills[activeSheet.type] : null

  return (
    <>
      <WorkbookHeader
        label={typePill && (
          <div className={styles.sheetBadges}>
            <span className={styles.typePill}>
              <typePill.Icon label="" />
              {typePill.name}
            </span>
            {sprintText && (
              <span className={styles.sprintLozenge} title={sprintText} aria-label={`Sprint: ${sprintText}`}>
                {sprintText}
              </span>
            )}
          </div>
        )}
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
            onAutoSum={autoSum}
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
          {(capacitySnapshot || tableSnapshot || sheet.cells) && <FormulaBar key={session?.id} position={selection}
            text={formulaBarText} isReadOnly={isFormulaBarReadOnly} onCommit={commitFormulaBar} />}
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
            const deleted = await workbook.delete(id)
            if (!deleted) setDeleteError(workbook.getSnapshot().deletionErrors[id] || 'Save changes successfully before deleting. Cancel and use the worksheet’s save retry or correction controls.')
            return deleted
          }} />}
      </div>
    </>
  )
}
