import { useCallback, useMemo, useState } from 'react'
import type { RefObject } from 'react'
import { saveCells } from '@/api/cells'
import type { CapacityGridHandle } from '@/features/capacity/capacityGrid'
import { rowFormatToFormatting } from '@/features/grid/grid'
import type { TableGridHandle } from '@/features/jira-table/JiraTableGrid'
import { cellKey } from '@/features/grid/types'
import type {
  BorderLines, CellBorders, CellFormatting, CellInput, CellPosition, CellRange, FontProperty, HAlign,
  RowFormatHandle, RowInputFormat, SpreadsheetGridHandle,
} from '@/features/grid/types'
import { cellsInRanges, isInRange, rangeBorders } from './rangeFormatting'
import type { WorksheetSession } from './workbookState'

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
export type FormatChange = { position: CellPosition; next: CellFormatting; input: CellInput }

/**
 * Whether the toolbar can format the open sheet's cells here.
 * From Jira and capacity sheets format in their own grid,
 * and a cell sheet that hasn't loaded has no cells to format
 *
 * @param session the open worksheet
 * @returns true if its cells take toolbar formatting
 */
export const canFormatCells = (session: WorksheetSession) =>
  Boolean(session.table || session.capacity) || session.load.state === 'ready'

/**
 * The format parts a toolbar change sets, as a From Jira or capacity sheet saves them.
 *
 * @param input the change as it would go to saveCells
 * @returns just its format parts
 */
export const formatPartsOf = (input: CellInput): RowInputFormat => {
  const format: RowInputFormat = {}
  if (input.isBold !== undefined) format.isBold = input.isBold
  if (input.isItalic !== undefined) format.isItalic = input.isItalic
  if (input.isStrikethrough !== undefined) format.isStrikethrough = input.isStrikethrough
  if (input.fontFamily !== undefined) format.fontFamily = input.fontFamily
  if (input.fontSize !== undefined) format.fontSize = input.fontSize
  if (input.fontColor !== undefined) format.fontColor = input.fontColor
  if (input.fillColor !== undefined) format.fillColor = input.fillColor
  if (input.hAlign !== undefined) format.hAlign = input.hAlign
  if (input.borders !== undefined) format.borders = input.borders
  return format
}

/**
 * The neighbour changes No Border needs.
 * a neighbour draws a shared edge inside its own cell, so No Border
 * also clears the lines that neighbours outside the selection draw along it
 *
 * @param ranges the selected blocks
 * @param currentFormatting a cell's formatting as shown now
 * @returns one change per neighbour that had a line on a shared edge
 */
export const clearNeighbourBorders = (
  ranges: CellRange[],
  currentFormatting: (position: CellPosition) => CellFormatting,
): FormatChange[] => {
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
  return [...neighbourChanges.values()]
}

/**
 * The toolbar's cell formatting for the open sheet.
 * shows changes straight away, saves them, and takes back any that fail
 *
 * @param session the open worksheet, or null
 * @param gridRef the cell grid, for its selected blocks
 * @param capacityRef the capacity grid, which formats its own cells
 * @param tableRef the From Jira table, which formats its own cells
 * @returns the shown formatting, the toolbar handlers and the format error
 */
export function useCellFormatting(
  session: WorksheetSession | null,
  gridRef: RefObject<SpreadsheetGridHandle>,
  capacityRef: RefObject<CapacityGridHandle>,
  tableRef: RefObject<TableGridHandle>,
) {
  const [formatError, setFormatError] = useState('')
  const [formatOverridesBySheet, setFormatOverridesBySheet] = useState<
    Record<string, Map<string, CellFormatting>>
  >({})
  const load = session?.load ?? null
  const sessionId = session?.id ?? ''

  /**
   * The grid that keeps its own formatting, on From Jira and capacity sheets.
   *
   * @returns that grid, or null on cell sheets
   */
  const rowGrid = (): RowFormatHandle | null => {
    if (session?.capacity) return capacityRef.current
    if (session?.table) return tableRef.current
    return null
  }

  /**
   * Every formatted cell's formatting, keyed by cellKey.
   * saved values first, then unsaved toolbar changes on top
   */
  const cellFormatting = useMemo(() => {
    const formatting = new Map<string, CellFormatting>()

    if (load?.state === 'ready' && 'cells' in load) {
      for (const cell of load.cells) {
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

    for (const [key, value] of formatOverridesBySheet[sessionId] ?? []) {
      formatting.set(key, value)
    }

    return formatting
  }, [load, sessionId, formatOverridesBySheet])

  /**
   * A cell's formatting as shown now.
   * cells with no formatting get the defaults
   *
   * @param position the cell
   * @returns its full formatting
   */
  const currentFormatting = (position: CellPosition): CellFormatting => {
    const grid = rowGrid()
    if (grid) return rowFormatToFormatting(grid.getFormat(position))

    const shown = cellFormatting.get(cellKey(position.rowIdx, position.colIdx))
    if (shown) return shown

    const savedCells = load?.state === 'ready' && 'cells' in load ? load.cells : []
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
    // From Jira and capacity grids show, save and retry their own changes
    const grid = rowGrid()
    if (grid) {
      const kept = grid.formatCells(changes.map(change => ({ position: change.position, format: formatPartsOf(change.input) })))
      if (kept === 0) setFormatError("Jira columns can't be formatted.")
      return
    }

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
   * Forgets a sheet's unsaved formatting, e.g. after rows or columns move.
   * stable, so the memoised grid's callbacks can use it
   *
   * @param sheetId the worksheet to forget
   */
  const clearFormatOverrides = useCallback((sheetId: string) => {
    setFormatOverridesBySheet(previous => ({ ...previous, [sheetId]: new Map() }))
  }, [])

  /**
   * The cells the toolbar formats: every selected block in the grid,
   * or just the active cell when the grid has no selection
   *
   * @param position the active cell
   * @returns the selected blocks
   */
  const selectedRanges = (position: CellPosition): CellRange[] => {
    const grid = rowGrid() ?? gridRef.current
    const ranges = grid?.getSelectedRanges() ?? []
    if (ranges.length > 0) return ranges
    return [{ firstRow: position.rowIdx, lastRow: position.rowIdx, firstCol: position.colIdx, lastCol: position.colIdx }]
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
    if (!session || !canFormatCells(session)) return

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

  /**
   * Sets every selected cell's fill colour from the toolbar.
   *
   * @param position the active cell
   * @param fillColor a #RRGGBB colour, or null to clear the fill
   */
  const setFillColor = (position: CellPosition, fillColor: string | null) => {
    if (!session || !canFormatCells(session)) return

    const changes: FormatChange[] = []
    for (const cell of cellsInRanges(selectedRanges(position))) {
      const next = { ...currentFormatting(cell), fillColor: fillColor }
      changes.push({ position: cell, next, input: { ...cell, fillColor: fillColor } })
    }
    saveFormatting(session.id, changes)
  }

  /**
   * Sets every selected cell's text alignment from the toolbar.
   *
   * @param position the active cell
   * @param hAlign left, center or right
   */
  const setAlign = (position: CellPosition, hAlign: HAlign) => {
    if (!session || !canFormatCells(session)) return

    const changes: FormatChange[] = []
    for (const cell of cellsInRanges(selectedRanges(position))) {
      const next = { ...currentFormatting(cell), hAlign: hAlign }
      changes.push({ position: cell, next, input: { ...cell, hAlign: hAlign } })
    }
    saveFormatting(session.id, changes)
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
  const setBorder = (position: CellPosition, lines: BorderLines | null, inside: boolean) => {
    if (!session || !canFormatCells(session)) return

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

    if (!lines) changes.push(...clearNeighbourBorders(ranges, currentFormatting))

    saveFormatting(session.id, changes)
  }

  return {
    cellFormatting,
    currentFormatting,
    toggleFormatting,
    setFillColor,
    setAlign,
    setBorder,
    clearFormatOverrides,
    formatError,
    setFormatError,
  }
}
