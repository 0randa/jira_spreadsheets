// Vitest: AutoSum picks a target cell and formula from the selection
import { test, expect } from 'vitest'

import { autoSumFormula } from '@/features/toolbar/autoSum'
import type { CellRange } from '@/features/grid/types'

const cell = (row: number, col: number): CellRange => ({ firstRow: row, lastRow: row, firstCol: col, lastCol: col })

test('single cell sums the run of numbers above it', () => {
  const data = [['x'], [1], ['2'], [3], ['']]
  expect(autoSumFormula(data, [cell(4, 0)], 'SUM')).toEqual({
    position: { rowIdx: 4, colIdx: 0 },
    formula: '=SUM(A2:A4)',
  })
})

test('single cell falls back to the run on its left', () => {
  const data = [[5, 6, '']]
  expect(autoSumFormula(data, [cell(0, 2)], 'SUM')?.formula).toBe('=SUM(A1:B1)')
})

test('the run stops at a blank or text cell', () => {
  const data = [[1], [''], [2], ['abc'], [3], ['']]
  expect(autoSumFormula(data, [cell(5, 0)], 'SUM')?.formula).toBe('=SUM(A5)')
})

test('a column range writes below it', () => {
  const data = [[1], [2], [3]]
  const range = { firstRow: 0, lastRow: 2, firstCol: 0, lastCol: 0 }
  expect(autoSumFormula(data, [range], 'SUM')).toEqual({
    position: { rowIdx: 3, colIdx: 0 },
    formula: '=SUM(A1:A3)',
  })
})

test('a row range writes to its right', () => {
  const data = [[1, 2, 3]]
  const range = { firstRow: 0, lastRow: 0, firstCol: 0, lastCol: 2 }
  expect(autoSumFormula(data, [range], 'SUM')).toEqual({
    position: { rowIdx: 0, colIdx: 3 },
    formula: '=SUM(A1:C1)',
  })
})

test('returns null with nothing numeric, no selection or a 2D block', () => {
  expect(autoSumFormula([['a'], ['']], [cell(1, 0)], 'SUM')).toBeNull()
  expect(autoSumFormula([[1]], [], 'SUM')).toBeNull()
  const block = { firstRow: 0, lastRow: 1, firstCol: 0, lastCol: 1 }
  expect(autoSumFormula([[1, 2], [3, 4]], [block], 'SUM')).toBeNull()
})

test('formula strings count as numbers and each function is used', () => {
  const data = [['=A1+1'], [2], ['']]
  expect(autoSumFormula(data, [cell(2, 0)], 'AVERAGE')?.formula).toBe('=AVERAGE(A1:A2)')
  expect(autoSumFormula(data, [cell(2, 0)], 'COUNT')?.formula).toBe('=COUNT(A1:A2)')
  expect(autoSumFormula(data, [cell(2, 0)], 'MAX')?.formula).toBe('=MAX(A1:A2)')
  expect(autoSumFormula(data, [cell(2, 0)], 'MIN')?.formula).toBe('=MIN(A1:A2)')
})
