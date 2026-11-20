import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { CapacityGridHandle } from '@/features/capacity/capacityGrid'
import { rowFormatToFormatting } from '@/features/grid/grid'
import type { TableGridHandle } from '@/features/jira-table/JiraTableGrid'
import { cellKey } from '@/features/grid/types'
import type {
  BorderLines, Cell, CellBorders, CellFormatting, CellInput, CellPosition, CellRange, FontProperty, HAlign,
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
 * @property input just the changed field, as the save queue sends it
 */
type FormatChange = { position: CellPosition; next: CellFormatting; input: CellInput }

/** The formatting fields setField can change. */
type FormattingField = FontProperty | 'fillColor' | 'hAlign'

/** A new value for one formatting field. */
type FieldValue = string | number | boolean | null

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
 * @param input the change as the save queue would send it
 * @returns just its format parts
 */
const formatPartsOf = (input: CellInput): RowInputFormat => {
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
  // unsaved toolbar formatting per sheet, tied to the saved cells it was drawn over.
  // once those are refetched they already hold our saved formatting, and other
  // viewers' changes, so overrides from before stop counting
  const [formatOverridesBySheet, setFormatOverridesBySheet] = useState<
    Record<string, { savedCells: Cell[]; formats: Map<string, CellFormatting> }>
  >({})
  const load = session?.load ?? null
  const sessionId = session?.id ?? ''
  const savedCells = load?.state === 'ready' && 'cells' in load ? load.cells : null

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
   * The unsaved formatting that still counts over the current saved cells.
   * once those are refetched they hold our earlier, saved formatting, so only
   * changes still waiting to save (made while the refetch ran) stay on top
   *
   * @param overrides a sheet's overrides, if any
   * @returns the ones to show, by cellKey
   */
  const overridesFor = (overrides: { savedCells: Cell[]; formats: Map<string, CellFormatting> } | undefined) => {
    const kept = new Map<string, CellFormatting>()
    if (!overrides) return kept
    for (const [key, value] of overrides.formats) {
      if (overrides.savedCells === savedCells || session?.cells?.isWaiting(key)) kept.set(key, value)
    }
    return kept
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

    for (const [key, value] of overridesFor(formatOverridesBySheet[sessionId])) {
      formatting.set(key, value)
    }

    return formatting
    // overridesFor reads the cell state, which only changes along with load
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

    // cellFormatting already holds every saved cell, so a miss means defaults
    const shown = cellFormatting.get(cellKey(position.rowIdx, position.colIdx))
    if (shown) return shown
    return {
      isBold: false,
      isItalic: false,
      isStrikethrough: false,
      fontFamily: 'Arial',
      fontSize: null,
      fontColor: null,
      fillColor: null,
      hAlign: null,
      borders: null,
    }
  }

  /**
   * Shows new formatting straight away, then queues it to save.
   * all the cells go in one batch with any edits waiting to save.
   * a toolbar change also becomes one undo step; undo and redo save the same way
   *
   * @param sheetId the open worksheet
   * @param changes one entry per cell to change
   * @param record false when this is an undo or redo, which mustn't add a step
   */
  const saveFormatting = (sheetId: string, changes: FormatChange[], record = true) => {
    // just the fields this change sets, before and after, so undo leaves
    // the cell's other formatting (maybe someone else's) alone
    const steps = changes.map(change => {
      const after = formatPartsOf(change.input)
      const shown = currentFormatting(change.position)
      const before = Object.fromEntries(
        Object.keys(after).map(field => [field, shown[field as keyof RowInputFormat]]),
      ) as RowInputFormat
      return { position: change.position, before, after }
    })

    // From Jira and capacity grids show, save and retry their own changes
    const grid = rowGrid()
    if (grid) {
      const kept = grid.formatCells(changes.map(change => ({ position: change.position, format: formatPartsOf(change.input) })))
      if (kept === 0) {
        setFormatError("Jira columns can't be formatted.")
        return
      }
    } else {
      if (!savedCells) return
      setFormatOverridesBySheet(previous => {
        const before = previous[sheetId]
        const formats = overridesFor(before)
        for (const change of changes) {
          formats.set(cellKey(change.position.rowIdx, change.position.colIdx), change.next)
        }
        return { ...previous, [sheetId]: { savedCells, formats } }
      })

      // the same queue as typing, so a format and an edit can't land out of order;
      // a failure shows in the save status and is retried like any edit
      session?.cells?.queueFormatting(changes.map(change => change.input))
    }

    if (!record) return
    // undo can run renders later, so it goes through the latest saveFormatting,
    // and puts each field back on top of whatever the cell shows by then
    const replay = (side: 'before' | 'after') => {
      const replayed: FormatChange[] = steps.map(step => ({
        position: step.position,
        next: { ...latestSave.current.currentFormatting(step.position), ...step[side] },
        input: { ...step.position, ...step[side] },
      }))
      latestSave.current.save(sheetId, replayed, false)
    }
    const historyGrid = grid ?? gridRef.current
    historyGrid?.recordUndo(() => replay('before'), () => replay('after'))
  }
  /** This render's saveFormatting and currentFormatting, for undo steps recorded by older renders. */
  const latestSave = useRef({ save: saveFormatting, currentFormatting })
  // after every render, so an undo always sees the newest saved cells and session
  useEffect(() => { latestSave.current = { save: saveFormatting, currentFormatting } })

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
   * Sets one formatting field to the same value on every selected cell.
   *
   * @param position the active cell
   * @param field which formatting field to set
   * @param value the new value
   */
  const setField = (position: CellPosition, field: FormattingField, value: FieldValue) => {
    if (!session || !canFormatCells(session)) return

    const changes: FormatChange[] = []
    for (const cell of cellsInRanges(selectedRanges(position))) {
      const next = { ...currentFormatting(cell), [field]: value }
      changes.push({ position: cell, next, input: { ...cell, [field]: value } })
    }
    saveFormatting(session.id, changes)
  }

  /**
   * Changes one font setting on every selected cell from the toolbar.
   * bold, italic and strikethrough follow the active cell like Excel:
   * on there turns it off everywhere, off turns it on everywhere.
   * font, size and colour are set to the value given
   *
   * @param position the active cell
   * @param property which font setting to change
   * @param value the new font, size or colour; unused for bold, italic and strikethrough
   */
  const toggleFormatting = (position: CellPosition, property: FontProperty, value: FieldValue = null) => {
    const isToggle = property === 'isBold' || property === 'isItalic' || property === 'isStrikethrough'
    // decided once from the active cell, so every cell ends up the same
    const newValue = isToggle ? !currentFormatting(position)[property] : value
    setField(position, property, newValue)
  }

  /**
   * Sets every selected cell's fill colour from the toolbar.
   *
   * @param position the active cell
   * @param fillColor a #RRGGBB colour, or null to clear the fill
   */
  const setFillColor = (position: CellPosition, fillColor: string | null) => {
    setField(position, 'fillColor', fillColor)
  }

  /**
   * Sets every selected cell's text alignment from the toolbar.
   *
   * @param position the active cell
   * @param hAlign left, center or right
   */
  const setAlign = (position: CellPosition, hAlign: HAlign) => {
    setField(position, 'hAlign', hAlign)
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
    formatError,
    setFormatError,
  }
}
