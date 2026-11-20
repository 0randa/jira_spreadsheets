// Handsontable: types describing cell changes and their sources
import type Handsontable from 'handsontable'
import type { CellChange, ChangeSource } from 'handsontable'

// Local grid definitions: cell types, dimensions, and coordinate keys
import { COL_COUNT, ROW_COUNT, cellKey } from './types'
import type {
  BorderSide, Cell, CellBorders, CellFormatting, CellInput, CellPosition, CellRange, JqlValue, RowInputFormat,
} from './types'

/** The saved cells laid out for the grid: text, queries and saved counts. */
export type LoadedGrid = {
  data: string[][]
  jql: Map<string, JqlValue>
  // the saved jira answer per jql cell, only cells that have one
  results: Map<string, number>
}

/**
 * Change sources that mean a person edited the grid, so the edit gets saved.
 * loadData/updateData and our own writes (e.g. a jql count with a custom source) are skipped.
 * every grid uses this list
 */
export const USER_SOURCES: ReadonlySet<string> = new Set([
  'edit',
  'CopyPaste.paste',
  'CopyPaste.cut',
  'Autofill.fill',
  'UndoRedo.undo',
  'UndoRedo.redo',
])

/**
 * Turns the saved cells into the 200 x 26 grid Handsontable shows.
 * jql cells show their saved result, or their query as text until one is
 * saved. the query itself goes in the map
 *
 * @param cells the saved cells, cells outside the grid are skipped
 * @returns the text grid, each query by cell key and each saved count by cell key
 */
export const cellsToGrid = (cells: Cell[]): LoadedGrid => {
  const data = Array.from({ length: ROW_COUNT }, () =>
    Array<string>(COL_COUNT).fill(''),
  )
  const jql = new Map<string, JqlValue>()
  const results = new Map<string, number>()

  for (const cell of cells) {
    const { rowIdx, colIdx } = cell
    if (rowIdx < 0 || rowIdx >= ROW_COUNT || colIdx < 0 || colIdx >= COL_COUNT) {
      continue
    }

    switch (cell.kind) {
      case 'manual':
      case 'formula':
        data[rowIdx][colIdx] = cell.value
        break
      case 'jql':
        data[rowIdx][colIdx] = cell.result === null ? `JQL: ${cell.value.jql}` : String(cell.result)
        jql.set(cellKey(rowIdx, colIdx), cell.value)
        if (cell.result !== null) results.set(cellKey(rowIdx, colIdx), cell.result)
        break
      case 'empty':
        break
    }
  }

  return { data, jql, results }
}

/**
 * Whether a value counts as empty, so clearing a cell isn't an edit of text.
 *
 * @param value a cell value
 * @returns true for null, undefined or an empty string
 */
const isBlank = (value: unknown) =>
  value === null || value === undefined || value === ''

/**
 * Turns one Handsontable afterChange batch into the cells to save.
 * User edits replace a query cell with manual text; programmatic writes are ignored.
 *
 * @param changes the batch from Handsontable, null when there is none
 * @param source what caused the change
 * @returns the cells to save, empty for programmatic writes
 */
export const changesToInputs = (
  changes: CellChange[] | null,
  source: ChangeSource | string,
): CellInput[] => {
  if (!changes || !USER_SOURCES.has(source)) return []

  const inputs: CellInput[] = []

  for (const [rowIdx, prop, oldValue, newValue] of changes) {
    if (typeof prop !== 'number') continue
    const colIdx = prop
    if (oldValue === newValue || (isBlank(oldValue) && isBlank(newValue))) {
      continue
    }

    inputs.push(
      isBlank(newValue)
        ? { rowIdx, colIdx, kind: 'empty', value: null }
        : { rowIdx, colIdx, kind: 'manual', value: String(newValue) },
    )
  }

  return inputs
}

/**
 * Convert a spreadsheet address (A1, Z200, AA1) into zero-based coordinates.
 *
 * @param reference the address, capital letters then a row from 1
 * @returns the row and column, or null when it isn't an address
 */
export const cellReferenceToPosition = (reference: string): CellPosition | null => {
  const match = /^([A-Z]+)([1-9]\d*)$/.exec(reference)
  if (!match) return null

  let column = 0
  for (const char of match[1]) column = column * 26 + char.charCodeAt(0) - 64
  const row = Number(match[2])
  if (!Number.isSafeInteger(column) || !Number.isSafeInteger(row)) return null
  return { rowIdx: row - 1, colIdx: column - 1 }
}

/**
 * Names a zero-based column the way a spreadsheet does: 0 is A, 25 is Z, 26 is AA.
 *
 * @param colIdx the zero-based column
 * @returns the column's letters
 */
export const columnLabel = (colIdx: number): string => {
  // columns count A..Z, then AA, AB.. like a base-26 number with no zero
  let letters = ''
  let column = colIdx + 1
  while (column > 0) {
    const remainder = (column - 1) % 26
    letters = String.fromCharCode(65 + remainder) + letters
    column = Math.floor((column - 1) / 26)
  }
  return letters
}

/**
 * Convert zero-based coordinates into a spreadsheet address, e.g. row 3 column 2 is C4.
 *
 * @param position the zero-based row and column
 * @returns the address
 */
export const positionToReference = ({ rowIdx, colIdx }: CellPosition): string =>
  `${columnLabel(colIdx)}${rowIdx + 1}`

/**
 * Selects a sheet's remembered cell when its grid opens, like Excel.
 * it doesn't take keyboard focus, so focus stays on the tab that was clicked.
 * a cell that's off the grid now (e.g. fewer Jira rows) is skipped
 *
 * @param hot the grid, null or undefined before it's ready
 * @param position the cell to select, null for none
 */
export const selectOnOpen = (hot: Pick<Handsontable, 'selectCell'> | null | undefined, position: CellPosition | null) => {
  if (!hot || !position) return
  hot.selectCell(position.rowIdx, position.colIdx, position.rowIdx, position.colIdx, true, false)
}

/**
 * One inset shadow along a cell side, `width` pixels in from the edge.
 *
 * @param side which side of the cell
 * @param width how far in from the edge, in px
 * @param colour the line colour
 * @returns the box-shadow part
 */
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
 *
 * @param side which side of the cell
 * @param line the line's style and colour
 * @param gapColour the colour of the gap in a double line
 * @returns the box-shadow parts for that side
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
export const applyStyle = (td: HTMLTableCellElement, formatting: CellFormatting | undefined) => {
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
 * Every selected block in a Handsontable grid, Ctrl-click adds more.
 *
 * @param hot the grid, null or undefined before it's ready
 * @returns the blocks, [] with nothing selected
 */
export const selectedRangesOf = (hot: Pick<Handsontable, 'getSelected'> | null | undefined): CellRange[] => {
  // each is [startRow, startCol, endRow, endCol], in the order it was dragged
  const selected = hot?.getSelected() ?? []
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
}

/**
 * Undoes or redoes the last user action, if there is one.
 *
 * @param hot the grid, null or undefined before it's ready
 * @param action 'undo' or 'redo'
 */
export const runHistory = (hot: Handsontable | null | undefined, action: 'undo' | 'redo') => {
  const plugin = hot?.getPlugin('undoRedo') as Handsontable.plugins.UndoRedo | undefined
  if (!plugin) return
  if (action === 'undo' && plugin.isUndoAvailable()) {
    plugin.undo()
  } else if (action === 'redo' && plugin.isRedoAvailable()) {
    plugin.redo()
  }
}

/**
 * A From Jira or capacity cell's saved format, as the full formatting the toolbar and styler use.
 * parts it doesn't have get the defaults
 *
 * @param format the cell's saved format, if any
 * @returns its full formatting
 */
export const rowFormatToFormatting = (format: RowInputFormat | undefined): CellFormatting => ({
  isBold: format?.isBold ?? false,
  isItalic: format?.isItalic ?? false,
  isStrikethrough: format?.isStrikethrough ?? false,
  fontFamily: format?.fontFamily ?? null,
  fontSize: format?.fontSize ?? null,
  fontColor: format?.fontColor ?? null,
  fillColor: format?.fillColor ?? null,
  hAlign: format?.hAlign ?? null,
  borders: format?.borders ?? null,
})
