import { columnLabel } from '@/features/import-export/exportSheet'
import type { CellPosition, CellRange } from '@/features/grid/types'

/** The functions the Sum button offers. */
export type AutoSumFunction = 'SUM' | 'AVERAGE' | 'COUNT' | 'MAX' | 'MIN'

/** The Sum menu items, in menu order. */
export const AUTO_SUM_FUNCTIONS: { fn: AutoSumFunction; label: string }[] = [
  { fn: 'SUM', label: 'Sum' },
  { fn: 'AVERAGE', label: 'Average' },
  { fn: 'COUNT', label: 'Count' },
  { fn: 'MAX', label: 'Max' },
  { fn: 'MIN', label: 'Min' },
]

/**
 * Checks if a cell counts as a number for AutoSum.
 * formula strings ("=...") count too, they're usually computed numbers in a sum column
 *
 * @param value the raw grid value
 * @returns true for numbers, numeric text and formulas
 */
const isNumericCell = (value: unknown): boolean => {
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'string') return false
  const text = value.trim()
  if (text === '') return false
  if (text.startsWith('=')) return true
  return Number.isFinite(Number(text))
}

/**
 * Writes a cell range like "B2:B9" (or "B2" for one cell).
 *
 * @param first top-left cell
 * @param last bottom-right cell
 * @returns the A1 range text
 */
const rangeText = (first: CellPosition, last: CellPosition): string => {
  const start = `${columnLabel(first.colIdx)}${first.rowIdx + 1}`
  const end = `${columnLabel(last.colIdx)}${last.rowIdx + 1}`
  if (start === end) return start
  return `${start}:${end}`
}

/**
 * Works out where an AutoSum formula goes and what it says.
 * one cell: sums the numbers above it (else to its left) into that cell.
 * a column range goes below it, a row range goes to its right.
 *
 * @param data the grid values, indexed [row][col]
 * @param ranges the selected blocks, the last one is used
 * @param fn the function to apply
 * @returns the target cell and formula, or null if there's nothing to sum
 */
export const autoSumFormula = (
  data: unknown[][],
  ranges: CellRange[],
  fn: AutoSumFunction,
): { position: CellPosition; formula: string } | null => {
  if (ranges.length === 0) return null
  const range = ranges[ranges.length - 1]
  const isOneCell = range.firstRow === range.lastRow && range.firstCol === range.lastCol

  if (isOneCell) {
    const row = range.firstRow
    const col = range.firstCol
    const position = { rowIdx: row, colIdx: col }

    // walk up while the cells are numbers
    let top = row
    while (top > 0 && isNumericCell(data[top - 1]?.[col])) top--
    if (top < row) {
      const first = { rowIdx: top, colIdx: col }
      const last = { rowIdx: row - 1, colIdx: col }
      return { position, formula: `=${fn}(${rangeText(first, last)})` }
    }

    // nothing above, so walk left
    let left = col
    while (left > 0 && isNumericCell(data[row]?.[left - 1])) left--
    if (left < col) {
      const first = { rowIdx: row, colIdx: left }
      const last = { rowIdx: row, colIdx: col - 1 }
      return { position, formula: `=${fn}(${rangeText(first, last)})` }
    }
    return null
  }

  const first = { rowIdx: range.firstRow, colIdx: range.firstCol }
  const last = { rowIdx: range.lastRow, colIdx: range.lastCol }

  // a 2D block is ambiguous, so skip it
  if (range.firstCol !== range.lastCol && range.firstRow !== range.lastRow) return null

  // only sum if the range has at least one number
  let hasNumber = false
  for (let row = range.firstRow; row <= range.lastRow; row++) {
    for (let col = range.firstCol; col <= range.lastCol; col++) {
      if (isNumericCell(data[row]?.[col])) hasNumber = true
    }
  }
  if (!hasNumber) return null

  const formula = `=${fn}(${rangeText(first, last)})`
  if (range.firstCol === range.lastCol) {
    return { position: { rowIdx: range.lastRow + 1, colIdx: range.firstCol }, formula }
  }
  return { position: { rowIdx: range.firstRow, colIdx: range.lastCol + 1 }, formula }
}
