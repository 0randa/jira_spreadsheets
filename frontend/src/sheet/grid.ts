import type { CellChange, ChangeSource } from 'handsontable'
import type { Cell, CellInput, JqlValue } from './types'
import { COL_COUNT, ROW_COUNT, cellKey } from './types'

export type LoadedGrid = {
  data: string[][]
  jql: Map<string, JqlValue>
}

// only edits a person made get saved. loadData/updateData and our own
// writes (e.g. a jql count with a custom source) are skipped
const USER_SOURCES: ReadonlySet<string> = new Set([
  'edit',
  'CopyPaste.paste',
  'CopyPaste.cut',
  'Autofill.fill',
  'UndoRedo.undo',
  'UndoRedo.redo',
])

/**
 * Turns the saved cells into the 200 x 26 grid Handsontable shows.
 * jql cells show their query as text, the query itself goes in the map
 */
export const cellsToGrid = (cells: Cell[]): LoadedGrid => {
  const data = Array.from({ length: ROW_COUNT }, () =>
    Array<string>(COL_COUNT).fill(''),
  )
  const jql = new Map<string, JqlValue>()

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
        data[rowIdx][colIdx] = `JQL: ${cell.value.jql}`
        jql.set(cellKey(rowIdx, colIdx), cell.value)
        break
      case 'empty':
        break
    }
  }

  return { data, jql }
}

const isBlank = (value: unknown) =>
  value === null || value === undefined || value === ''

/**
 * Turns one Handsontable afterChange batch into the cells to save.
 * jql cells are never saved from here, so a stray write can't wipe a query
 */
export const changesToInputs = (
  changes: CellChange[] | null,
  source: ChangeSource | string,
  isJql: (rowIdx: number, colIdx: number) => boolean,
): CellInput[] => {
  if (!changes || !USER_SOURCES.has(source)) return []

  const inputs: CellInput[] = []

  for (const [rowIdx, prop, oldValue, newValue] of changes) {
    if (typeof prop !== 'number') continue
    const colIdx = prop
    if (isJql(rowIdx, colIdx)) continue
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
