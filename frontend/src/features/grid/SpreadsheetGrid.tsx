// React and Handsontable: render the grid and expose a small imperative handle
import { HotTable } from '@handsontable/react-wrapper'
import type { HotTableRef } from '@handsontable/react-wrapper'
import type { CellChange, CellProperties, ChangeSource, HotInstance } from 'handsontable'
import { forwardRef, memo, useImperativeHandle, useEffect, useRef, useMemo } from 'react'

// Local grid definitions: dimensions, selection coordinates, and handle types
import type { CellState, CellSnapshot } from './cellState'
import { managedHistorySources, recordCellAction } from './cellHistory'
import { columnLabel, selectOnOpen } from './grid'
import { COL_COUNT, ROW_COUNT, ROW_HEADER_WIDTH, cellKey } from './types'
import type {
  BorderSide,
  CellBorders,
  CellInput,
  CellFormatting,
  CellPosition,
  CellRange,
  SpreadsheetGridHandle,
} from './types'
// Grid styles: preserve base CSS → theme CSS → local overrides
import 'handsontable/styles/handsontable.min.css'
import 'handsontable/styles/ht-theme-main.min.css'
import './SpreadsheetGrid.css'
import './registerHandsontable'
import Handsontable from 'handsontable'

// Hyperformula:
import { HyperFormula } from 'hyperformula'

/** A copied or cut range, as Handsontable reports it. */
type CopyRange = { startRow: number; startCol: number; endRow: number; endCol: number }

// Real cell state for the last copy/cut, so JQL cells survive a paste.
// Module-level (not a ref) because the grid remounts per worksheet,
// so this also lets you paste across worksheets.
let internalClip: { values: string[][]; cells: CellSnapshot[][] } | null = null

/** Whether two grids of values are the same, cell for cell. */
const sameValues = (a: unknown[][], b: unknown[][]) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Finds the top-left corner of some ranges.
 *
 * @param ranges the copied or cut ranges, in any drag direction
 * @returns the smallest row and column across them
 */
const topLeft = (ranges: CopyRange[]) => ({
  row: Math.min(...ranges.map(r => Math.min(r.startRow, r.endRow))),
  col: Math.min(...ranges.map(r => Math.min(r.startCol, r.endCol))),
})

/**
 * Copies a cell snapshot to a new position.
 *
 * @param snapshot the cell to copy
 * @param position where the copy goes
 * @returns the copy, with its own query object if it's a Jira cell
 */
const moveTo = ({ input, display }: CellSnapshot, { rowIdx, colIdx }: CellPosition): CellSnapshot => ({
  input: (input.kind === 'jql'
    ? { ...input, rowIdx, colIdx, value: { ...input.value } }
    : { ...input, rowIdx, colIdx }) as CellInput,
  display,
})

/** One inset shadow along a cell side, `width` pixels in from the edge. */
const insetLine = (side: keyof CellBorders, width: number, colour: string) => {
  if (side === 'top') return `inset 0 ${width}px 0 ${colour}`
  if (side === 'bottom') return `inset 0 -${width}px 0 ${colour}`
  if (side === 'left') return `inset ${width}px 0 0 ${colour}`
  return `inset -${width}px 0 0 ${colour}`
}

/**
 * The shadows that draw one border side.
 * earlier shadows paint over later ones, so a double line is
 * a line at 1px, a gap in the cell's background at 2px, and a line at 3px
 */
const sideShadows = (side: keyof CellBorders, line: BorderSide, gapColour: string) => {
  if (line.style === 'double') {
    return [
      insetLine(side, 1, line.color),
      insetLine(side, 2, gapColour),
      insetLine(side, 3, line.color),
    ]
  }
  if (line.style === 'thick') return [insetLine(side, 3, line.color)]
  if (line.style === 'medium') return [insetLine(side, 2, line.color)]
  // thin, dashed and dotted are all drawn as one solid pixel
  return [insetLine(side, 1, line.color)]
}

/**
 * Styles a cell's td from its formatting. Borders are drawn as inset shadows:
 * a real CSS border would make the cell a pixel bigger and push it out of
 * line with the row and column headers.
 *
 * @param td the cell element Handsontable is rendering
 * @param formatting the cell's formatting, if it has any
 */
const applyStyle = (td: HTMLTableCellElement, formatting: CellFormatting | undefined) => {
  td.style.fontWeight = formatting?.isBold ? 'bold' : ''
  td.style.fontStyle = formatting?.isItalic ? 'italic' : ''
  td.style.textDecoration = formatting?.isStrikethrough ? 'line-through' : ''
  td.style.fontFamily = formatting?.fontFamily ?? ''
  td.style.fontSize = formatting?.fontSize ? `${formatting.fontSize}px` : ''
  td.style.color = formatting?.fontColor ?? ''
  td.style.backgroundColor = formatting?.fillColor ?? ''
  td.style.textAlign = formatting?.hAlign ?? ''

  const borders = formatting?.borders
  // the gap in a double line should look like the cell behind it
  const gapColour = formatting?.fillColor ?? 'var(--ds-surface, #FFFFFF)'
  const shadows: string[] = []
  if (borders?.top) shadows.push(...sideShadows('top', borders.top, gapColour))
  if (borders?.right) shadows.push(...sideShadows('right', borders.right, gapColour))
  if (borders?.bottom) shadows.push(...sideShadows('bottom', borders.bottom, gapColour))
  if (borders?.left) shadows.push(...sideShadows('left', borders.left, gapColour))
  td.style.boxShadow = shadows.join(', ')
}

/**
 * Pastes the last in-app copy at a cell, keeping Jira cells as Jira cells.
 * cells past the edge of the grid are dropped
 *
 * @param hot the Handsontable instance, if it's mounted
 * @param cells the sheet's cell state, if there is one
 * @param row the paste's first row
 * @param col the paste's first column
 * @returns whether anything was pasted (false with no grid or nothing copied)
 */
const pasteInternal = (hot: HotInstance | null | undefined, cells: CellState | null | undefined, row: number, col: number) => {
  if (!cells || !hot || !internalClip) return false
  const next: CellSnapshot[] = []
  let lastRow = row
  let lastCol = col
  for (let i = 0; i < internalClip.cells.length; i++) {
    const line = internalClip.cells[i]
    for (let j = 0; j < line.length; j++) {
      const rowIdx = row + i
      const colIdx = col + j
      if (rowIdx >= ROW_COUNT || colIdx >= COL_COUNT) continue
      lastRow = Math.max(lastRow, rowIdx)
      lastCol = Math.max(lastCol, colIdx)
      next.push(moveTo(line[j], { rowIdx, colIdx }))
    }
  }
  cells.apply(next)
  hot.selectCell(row, col, lastRow, lastCol)
  return true
}

/** What the grid needs from its owner: cell state, formatting, and callbacks. */
type Props = {
  cells?: CellState | null
  cellFormatting: ReadonlyMap<string, CellFormatting>
  data: string[][]
  selectedCell: CellPosition | null
  onSelection: (position: CellPosition) => void
  onChange: (changes: CellChange[] | null, source: ChangeSource) => void
  // right-click insert and delete; the owner saves it and shows the moved cells
  onChangeLines?: (change: 'insert' | 'delete', axis: 'row' | 'col', start: number, count: number) => Promise<void>
  // read-only while a row or column insert or delete runs
  isLocked?: boolean
}

/** The selected lines, first to last, from a Handsontable range. Header cells (-1) count as line 0. */
type SelectedLines = { firstRow: number; lastRow: number; firstCol: number; lastCol: number }

/** Which side of the selection an insert goes. */
type InsertSide = 'above' | 'below' | 'left' | 'right'

/**
 * Names some lines, e.g. "row 3", "rows 3–5", "columns B–D".
 *
 * @param axis 'row' or 'col'
 * @param first the first line, 0-based
 * @param last the last line, 0-based
 * @returns the name
 */
const lineRange = (axis: 'row' | 'col', first: number, last: number) => {
  const name = axis === 'row' ? 'row' : 'column'
  const label = (index: number) => axis === 'row' ? String(index + 1) : columnLabel(index)
  if (first === last) return `${name} ${label(first)}`
  return `${name}s ${label(first)}–${label(last)}`
}

/**
 * The menu text for deleting some lines, e.g. "Delete row 3", "Delete rows 3–5", "Delete columns B–D".
 *
 * @param axis 'row' or 'col'
 * @param first the first line, 0-based
 * @param last the last line, 0-based
 * @returns the label
 */
const deleteLabel = (axis: 'row' | 'col', first: number, last: number) => `Delete ${lineRange(axis, first, last)}`

/**
 * The menu text for inserting some lines, e.g. "Insert row above", "Insert 3 columns left".
 *
 * @param side where the new lines go
 * @param count how many, the number of selected lines
 * @returns the label
 */
const insertLabel = (side: InsertSide, count: number) => {
  const name = side === 'above' || side === 'below' ? 'row' : 'column'
  if (count === 1) return `Insert ${name} ${side}`
  return `Insert ${count} ${name}s ${side}`
}

/**
 * Builds the formula engine for a blank grid, with HyperFormula's own undo turned off.
 * this grid keeps one undo step per user action (cellHistory.ts), and every write,
 * undo or not, already updates the engine. HyperFormula's own stack also counts refreshes
 * and query results, so undoing it reverts the wrong cells and redo throws.
 * the Formulas plugin always calls engine.undo()/redo() alongside the grid's,
 * so they're swapped for ones that change nothing
 *
 * @returns the engine for the Formulas plugin
 */
const buildFormulaEngine = () => {
  const engine = HyperFormula.buildEmpty({ licenseKey: 'internal-use-in-handsontable', undoLimit: 0 })
  // [] tells the plugin no other cells changed
  engine.undo = () => []
  engine.redo = () => []
  return engine
}

/**
 * The Blank Grid and Import CSV grid.
 * shows cell state's text, and sends edits, selections and menu actions to its owner
 */
export const SpreadsheetGrid = memo(forwardRef<SpreadsheetGridHandle, Props>(
  function SpreadsheetGrid({ cells, cellFormatting, data, selectedCell, onSelection, onChange, onChangeLines, isLocked = false }, ref) {
    const hotRef = useRef<HotTableRef>(null)

    const hyperformulaInstance = useMemo(buildFormulaEngine, [])

    /** Undoes the last user action, if there is one. */
    const undo = () => {
      const hot = hotRef.current?.hotInstance
      if (!hot) return
      const plugin = hot.getPlugin('undoRedo') as Handsontable.plugins.UndoRedo
      if (plugin.isUndoAvailable()) plugin.undo()
    }

    /** Redoes the last undone action, if there is one. */
    const redo = () => {
      const hot = hotRef.current?.hotInstance
      if (!hot) return
      const plugin = hot.getPlugin('undoRedo') as Handsontable.plugins.UndoRedo
      if (plugin.isRedoAvailable()) plugin.redo()
    }

    useEffect(() => {
      const hot = hotRef.current?.hotInstance
      if (!hot || !cells) return
      return cells.attach({
        write: (values, source) => hot.setDataAtCell(values.map(({ input, display }) =>
          [input.rowIdx, input.colIdx, display]), source),
        hasDraft: () => {
          const editor = hot.getActiveEditor()
          if (!editor?.isOpened() || editor.row === null || editor.col === null) return false
          return String(editor.getValue() ?? '') !== (cells.snapshot({ rowIdx: editor.row, colIdx: editor.col })?.display ?? '')
        },
        isEditing: position => {
          const editor = hot.getActiveEditor()
          return Boolean(editor?.isOpened() && editor.row === position.rowIdx && editor.col === position.colIdx)
        },
        record: action => recordCellAction(hot, cells, action),
      })
    }, [cells])

    useImperativeHandle(ref, () => ({
      isReady: () => Boolean(hotRef.current?.hotInstance),
      commitEdit: () => hotRef.current?.hotInstance?.getActiveEditor()?.finishEditing(),
      getData: () => hotRef.current?.hotInstance?.getData() ?? [],
      undo,
      redo,
      writeCell: ({ rowIdx, colIdx }, value, source) => {
        const hot = hotRef.current?.hotInstance
        if (!hot) throw new Error('Spreadsheet is not ready.')
        hot.setDataAtCell(rowIdx, colIdx, value, source)
      },
      copy: () => {
        hotRef.current?.hotInstance?.getPlugin('copyPaste').copy()
      },
      paste: async () => {
        const hot = hotRef.current?.hotInstance
        if (!hot) return
        try {
          const text = await navigator.clipboard.readText()
          if (text) hot.getPlugin('copyPaste').paste(text)
          return
        } catch (e) {
          console.warn('Clipboard read blocked, using in-app clipboard', e)
        }
        const start = hot.getSelectedRangeLast()?.getTopStartCorner()
        if (start?.row != null && start?.col != null) {
          pasteInternal(hot, cells, start.row, start.col)
        }
      },
      getSelectedRanges: () => {
        // each is [startRow, startCol, endRow, endCol], in the order it was dragged
        const selected = hotRef.current?.hotInstance?.getSelected() ?? []
        const ranges: CellRange[] = []
        for (const [startRow, startCol, endRow, endCol] of selected) {
          // clicking a header selects from -1, which is the header itself
          ranges.push({
            firstRow: Math.max(0, Math.min(startRow, endRow)),
            lastRow: Math.max(0, startRow, endRow),
            firstCol: Math.max(0, Math.min(startCol, endCol)),
            lastCol: Math.max(0, startCol, endCol),
          })
        }
        return ranges
      },
      // paste falls back to pasteInternal, which reads cells, so rebuild when cells changes
    }), [cells])

    useEffect(() => {
      hotRef.current?.hotInstance?.render()
    }, [cellFormatting])

    // only when the grid opens; later selections come from the user
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => selectOnOpen(hotRef.current?.hotInstance, selectedCell), [])

    /** The last selected range as rows and columns, or null with nothing selected. */
    const selectedLines = (): SelectedLines | null => {
      const range = hotRef.current?.hotInstance?.getSelectedRangeLast()
      if (!range) return null
      const { from, to } = range
      if (from.row === null || to.row === null || from.col === null || to.col === null) return null
      // clicking a header selects from -1, which is the header itself
      return {
        firstRow: Math.max(0, Math.min(from.row, to.row)),
        lastRow: Math.max(0, from.row, to.row),
        firstCol: Math.max(0, Math.min(from.col, to.col)),
        lastCol: Math.max(0, from.col, to.col),
      }
    }

    /** Clears undo history, since its steps point at cells that have moved. */
    const clearUndo = () => {
      const undoRedo = hotRef.current?.hotInstance?.getPlugin('undoRedo') as Handsontable.plugins.UndoRedo | undefined
      undoRedo?.clear()
    }

    /**
     * Deletes the selected rows or columns, then clears undo history.
     *
     * @param axis 'row' or 'col'
     */
    const deleteSelected = async (axis: 'row' | 'col') => {
      const lines = selectedLines()
      if (!lines || !onChangeLines) return
      const first = axis === 'row' ? lines.firstRow : lines.firstCol
      const last = axis === 'row' ? lines.lastRow : lines.lastCol
      await onChangeLines('delete', axis, first, last - first + 1)
      clearUndo()
    }

    /**
     * Works out an insert from the selection: as many lines as are selected,
     * before the first one (above, left) or after the last (below, right).
     * the grid doesn't grow, so the last lines get pushed off the end
     *
     * @param side where the new lines go
     * @returns the insert, with pushedOff naming the lines that would fall off
     *   if one has a value, or null with nothing selected
     */
    const insertTarget = (side: InsertSide) => {
      const hot = hotRef.current?.hotInstance
      const lines = selectedLines()
      if (!hot || !lines) return null

      const axis: 'row' | 'col' = side === 'above' || side === 'below' ? 'row' : 'col'
      const first = axis === 'row' ? lines.firstRow : lines.firstCol
      const last = axis === 'row' ? lines.lastRow : lines.lastCol
      const count = last - first + 1
      let start = first
      if (side === 'below' || side === 'right') start = last + 1
      const size = axis === 'row' ? hot.countRows() : hot.countCols()

      // the backend refuses rather than lose them, so say which to clear
      let pushedOff = ''
      for (let index = size - count; index < size; index++) {
        const values = axis === 'row' ? hot.getDataAtRow(index) : hot.getDataAtCol(index)
        const hasValue = values.some(value => value !== null && value !== undefined && value !== '')
        if (hasValue) pushedOff = lineRange(axis, size - count, size - 1)
      }
      return { axis, start, count, fits: start + count <= size, pushedOff }
    }

    /**
     * Inserts blank lines next to the selection, then clears undo history.
     *
     * @param side where the new lines go
     */
    const insertSelected = async (side: InsertSide) => {
      const target = insertTarget(side)
      if (!target || !onChangeLines) return
      await onChangeLines('insert', target.axis, target.start, target.count)
      clearUndo()
    }

    /**
     * Builds one insert item for the right-click menu.
     *
     * @param side where the new lines go
     * @returns the item, disabled while locked or when the lines can't be inserted
     */
    const insertItem = (side: InsertSide) => ({
      name: () => {
        const target = insertTarget(side)
        if (!target) return insertLabel(side, 1)
        const label = insertLabel(side, target.count)
        if (target.pushedOff) return `${label} (clear ${target.pushedOff} first)`
        return label
      },
      disabled: () => {
        const target = insertTarget(side)
        if (!onChangeLines || isLocked || !target) return true
        return !target.fits || target.pushedOff !== ''
      },
      callback: () => void insertSelected(side),
    })

    // right-click like Excel/Sheets. Custom keys, not Handsontable's insert/remove_row:
    // those would grow or shrink the fixed 200 x 26 grid. Rebuilt only when the lock changes
    const contextMenu = useMemo(() => {
      const canDelete = () => Boolean(onChangeLines) && !isLocked && selectedLines() !== null
      return {
        items: {
          cut: {},
          copy: {},
          separator: { name: '---------' },
          insert_above: insertItem('above'),
          insert_below: insertItem('below'),
          insert_left: insertItem('left'),
          insert_right: insertItem('right'),
          separator_delete: { name: '---------' },
          delete_rows: {
            name: () => {
              const lines = selectedLines()
              return lines ? deleteLabel('row', lines.firstRow, lines.lastRow) : 'Delete row'
            },
            disabled: () => !canDelete(),
            callback: () => void deleteSelected('row'),
          },
          delete_columns: {
            name: () => {
              const lines = selectedLines()
              return lines ? deleteLabel('col', lines.firstCol, lines.lastCol) : 'Delete column'
            },
            disabled: () => !canDelete(),
            callback: () => void deleteSelected('col'),
          },
        },
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [onChangeLines, isLocked])

    /**
     * Keeps the real cells of a copy or cut, so Jira cells survive a paste.
     *
     * @param values the copied text
     * @param ranges the copied ranges
     */
    const remember = (values: unknown[][], ranges: CopyRange[]) => {
      if (!cells || !ranges.length) { internalClip = null; return }
      const { row, col } = topLeft(ranges)
      const grid = values.map((line, i) =>
        line.map((_, j) => cells.snapshot({ rowIdx: row + i, colIdx: col + j })))
      internalClip = grid.every(line => line.every(Boolean))
        ? { values: values.map(line => line.map(String)), cells: grid as CellSnapshot[][] }
        : null
    }

    return (
      <HotTable
        ref={hotRef}
        className="spreadsheet-grid"
        data={data}
        minRows={ROW_COUNT}
        maxRows={ROW_COUNT}
        minCols={COL_COUNT}
        maxCols={COL_COUNT}
        rowHeaders
        rowHeaderWidth={ROW_HEADER_WIDTH}
        colHeaders
        width="100%"
        height="100%"
        colWidths="120px"
        licenseKey="non-commercial-and-evaluation"
        cells={(row, col) => {
          const formatting = cellFormatting.get(cellKey(row, col))
          const className = [
            selectedCell?.rowIdx === row && selectedCell?.colIdx === col && 'query-target-cell',
            cells?.snapshot({ rowIdx: row, colIdx: col })?.input.kind === 'jql' && 'cell-jql',
          ].filter(Boolean).join(' ')

          return {
            className,
            renderer: (instance: HotInstance, td: HTMLTableCellElement, cellRow: number, cellCol: number, prop: string | number, value: unknown, cellProperties: CellProperties) => {
              Handsontable.renderers.TextRenderer(
                instance, td, cellRow, cellCol, prop, value, cellProperties,
              )
              applyStyle(td, formatting)
            },
          }
        }}
        beforeUndoStackChange={(_actions, source) => {
          if (cells && source && managedHistorySources.has(source)) return false
        }}
        undoRedo={true}
        afterBeginEditing={(row, col) => cells?.invalidate({ rowIdx: row, colIdx: col })}
        afterChange={onChange}
        afterSelection={(rowIdx, colIdx) => {
          if (rowIdx >= 0 && colIdx >= 0) onSelection({ rowIdx, colIdx })
        }}
        outsideClickDeselects={false}
        beforeCopy={(values, ranges) => remember(values, ranges)}
        beforeCut={(values, ranges) => remember(values, ranges)}
        beforePaste={(pasted, ranges) => {
          if (!internalClip || !ranges.length || !sameValues(internalClip.values, pasted)) return
          const { row, col } = topLeft(ranges)
          if (pasteInternal(hotRef.current?.hotInstance, cells, row, col)) return false
        }}
        formulas={{ engine: hyperformulaInstance }}
        readOnly={isLocked}
        contextMenu={contextMenu}
      />
    )
  },
))
