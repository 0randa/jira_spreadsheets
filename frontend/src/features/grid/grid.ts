// Handsontable: types describing cell changes and their sources
import type Handsontable from 'handsontable'
import type { CellChange, ChangeSource } from 'handsontable'

// Local grid definitions: cell types, dimensions, and coordinate keys
import { COL_COUNT, ROW_COUNT, cellKey } from './types'
import type { Cell, CellInput, CellPosition, JqlValue } from './types'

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

const isBlank = (value: unknown) =>
  value === null || value === undefined || value === ''

/**
 * Turns one Handsontable afterChange batch into the cells to save.
 * User edits replace a query cell with manual text; programmatic writes are ignored.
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

/** Convert a spreadsheet address (A1, Z200, AA1) into zero-based coordinates. */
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

/** Convert zero-based coordinates into a spreadsheet address, e.g. row 3 column 2 is C4. */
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
