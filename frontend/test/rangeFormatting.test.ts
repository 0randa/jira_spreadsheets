import { expect, test } from 'vitest'
import type { BorderLines, CellRange } from '@/features/grid/types'
import { cellsInRanges, rangeBorders } from '@/features/workbook/rangeFormatting'

// B2:C3 as 0-based rows 1–2 and columns 1–2
const square: CellRange = { firstRow: 1, lastRow: 2, firstCol: 1, lastCol: 2 }
const everySide: BorderLines = { top: 'thin', right: 'thin', bottom: 'thin', left: 'thin' }

/**
 * The sides each cell of the square gets, as 'B2:top,left' strings.
 *
 * @param lines the option's sides
 * @param inside true for All Borders
 * @returns one string per cell
 */
const sidesDrawn = (lines: BorderLines, inside: boolean) =>
  cellsInRanges([square]).map(position => {
    const borders = rangeBorders(square, position, null, lines, inside)
    const name = `${String.fromCharCode(65 + position.colIdx)}${position.rowIdx + 1}`
    return `${name}:${Object.keys(borders).join(',')}`
  })

test('range borders draw only the edges an option names, like Excel', () => {
  expect(sidesDrawn(everySide, false)).toEqual(['B2:top,left', 'C2:top,right', 'B3:bottom,left', 'C3:right,bottom'])
  expect(sidesDrawn(everySide, true)).toEqual(['B2:top,left', 'C2:top,right,left', 'B3:top,bottom,left', 'C3:top,right,bottom,left'])
  expect(sidesDrawn({ bottom: 'thin' }, false)).toEqual(['B2:', 'C2:', 'B3:bottom', 'C3:bottom'])

  const kept = rangeBorders(square, { rowIdx: 1, colIdx: 1 }, { right: { color: '#000000', style: 'thick' } }, { top: 'thin' }, false)
  expect(kept.right).toEqual({ color: '#000000', style: 'thick' })
})

test('cells in ranges come back once each, row by row', () => {
  const overlapping: CellRange = { firstRow: 2, lastRow: 2, firstCol: 2, lastCol: 3 }

  expect(cellsInRanges([square, overlapping])).toEqual([
    { rowIdx: 1, colIdx: 1 }, { rowIdx: 1, colIdx: 2 },
    { rowIdx: 2, colIdx: 1 }, { rowIdx: 2, colIdx: 2 },
    { rowIdx: 2, colIdx: 3 },
  ])
  expect(cellsInRanges([{ firstRow: 0, lastRow: 0, firstCol: 4, lastCol: 4 }])).toEqual([{ rowIdx: 0, colIdx: 4 }])
})
