import type { BorderLines, CellBorders, CellPosition, CellRange } from '@/features/grid/types'
import { cellKey } from '@/features/grid/types'

/** The grey every toolbar border uses, so it shows in both themes. */
export const borderColour = '#8590A2'

/** A cell's four border sides, in the order they're checked. */
export const borderSides = ['top', 'right', 'bottom', 'left'] as const

/**
 * Every cell in some selected ranges.
 * ranges can overlap with Ctrl-click, so each cell comes back once
 *
 * @param ranges the selected blocks
 * @returns their cells, row by row
 */
export const cellsInRanges = (ranges: CellRange[]): CellPosition[] => {
  const seen = new Set<string>()
  const cells: CellPosition[] = []
  for (const range of ranges) {
    for (let rowIdx = range.firstRow; rowIdx <= range.lastRow; rowIdx++) {
      for (let colIdx = range.firstCol; colIdx <= range.lastCol; colIdx++) {
        const key = cellKey(rowIdx, colIdx)
        if (seen.has(key)) continue
        seen.add(key)
        cells.push({ rowIdx, colIdx })
      }
    }
  }
  return cells
}

/**
 * Whether a cell is inside a range.
 *
 * @param range the block
 * @param position the cell
 * @returns true if it's in the block
 */
export const isInRange = (range: CellRange, position: CellPosition) =>
  position.rowIdx >= range.firstRow && position.rowIdx <= range.lastRow &&
  position.colIdx >= range.firstCol && position.colIdx <= range.lastCol

/**
 * One cell's borders after a Borders menu option is used on a range, like Excel.
 * a side is only drawn where the cell is on that edge of the range,
 * so Bottom Border draws the bottom row and Outside Borders draws the outline.
 * All Borders (inside) also draws the lines between cells, each once:
 * every cell draws its top and left, the far edges draw bottom and right.
 * sides that aren't drawn keep their line
 *
 * @param range the block the cell is in
 * @param position the cell
 * @param current the cell's borders now, null for none
 * @param lines the sides the option draws and their style
 * @param inside true for All Borders, which also draws the lines inside the range
 * @returns the cell's new borders
 */
export const rangeBorders = (
  range: CellRange,
  position: CellPosition,
  current: CellBorders | null,
  lines: BorderLines,
  inside: boolean,
): CellBorders => {
  const onEdge = {
    top: inside || position.rowIdx === range.firstRow,
    right: position.colIdx === range.lastCol,
    bottom: position.rowIdx === range.lastRow,
    left: inside || position.colIdx === range.firstCol,
  }

  const borders: CellBorders = { ...current }
  for (const side of borderSides) {
    const style = lines[side]
    if (style && onEdge[side]) {
      borders[side] = { color: borderColour, style: style }
    }
  }
  return borders
}
