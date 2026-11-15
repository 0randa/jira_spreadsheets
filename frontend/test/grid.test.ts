// Handsontable and Vitest: change-event types and conversion assertions
import type { CellChange } from 'handsontable'
import { test, expect } from 'vitest'

// Frontend grid logic: convert stored cells, edits, and spreadsheet coordinates
import { cellsToGrid, changesToInputs, cellReferenceToPosition, columnLabel, positionToReference } from '@/features/grid/grid'
import type { Cell } from '@/features/grid/types'

const base = {
  sheetId: 's1',
  isBold: false,
  isItalic: false,
  fontSize: null,
  fontColor: null,
  isStrikethrough: false,
  fillColor: null,
  hAlign: null,
  fontFamily: null,
  borders: null,
  updatedBy: null,
  updatedAt: '2026-10-13T00:00:00Z',
}

test('cellsToGrid always makes a 200 x 26 grid', () => {
  const { data } = cellsToGrid([])
  expect(data).toHaveLength(200)
  expect(data.every((row) => row.length === 26)).toBe(true)
  expect(data[199][25]).toBe('')
})

test('cellsToGrid puts each value at its row and column', () => {
  const cells: Cell[] = [
    { ...base, rowIdx: 0, colIdx: 0, kind: 'manual', value: 'hello' },
    { ...base, rowIdx: 4, colIdx: 2, kind: 'manual', value: '42' },
    { ...base, rowIdx: 1, colIdx: 1, kind: 'formula', value: '=A1' },
  ]
  const { data } = cellsToGrid(cells)
  expect(data[0][0]).toBe('hello')
  expect(data[4][2]).toBe('42')
  expect(data[1][1]).toBe('=A1')
})

test('cellsToGrid keeps jql queries in the map, not the text', () => {
  const value = { jql: 'status = Done', metric: 'count' as const }
  const { data, jql } = cellsToGrid([
    { ...base, rowIdx: 2, colIdx: 3, kind: 'jql', value, result: null, syncedAt: null },
  ])
  expect(data[2][3]).toBe('JQL: status = Done')
  expect(jql.get('2:3')).toEqual(value)
})

test('cellsToGrid shows a saved jql result instead of the query', () => {
  const value = { jql: 'status = Done', metric: 'count' as const }
  const { data, results } = cellsToGrid([
    { ...base, rowIdx: 2, colIdx: 3, kind: 'jql', value, result: 53, syncedAt: null },
    { ...base, rowIdx: 2, colIdx: 4, kind: 'jql', value, result: null, syncedAt: null },
  ])
  expect(data[2][3]).toBe('53')
  expect(results.get('2:3')).toBe(53)
  expect(results.has('2:4')).toBe(false)
})

test('cellsToGrid skips cells outside the grid', () => {
  const { data } = cellsToGrid([
    { ...base, rowIdx: 200, colIdx: 0, kind: 'manual', value: 'x' },
  ])
  expect(data).toHaveLength(200)
})

test('changesToInputs saves typed values as manual text', () => {
  const changes: CellChange[] = [[0, 0, '', 'hi']]
  expect(changesToInputs(changes, 'edit')).toEqual([
    { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'hi' },
  ])
})

test('changesToInputs turns numbers into text', () => {
  const changes: CellChange[] = [[1, 2, '', 7]]
  expect(changesToInputs(changes, 'edit')).toEqual([
    { rowIdx: 1, colIdx: 2, kind: 'manual', value: '7' },
  ])
})

test('changesToInputs clears a cell for null and empty string', () => {
  const changes: CellChange[] = [
    [0, 0, 'a', null],
    [0, 1, 'b', ''],
  ]
  expect(changesToInputs(changes, 'edit')).toEqual([
    { rowIdx: 0, colIdx: 0, kind: 'empty', value: null },
    { rowIdx: 0, colIdx: 1, kind: 'empty', value: null },
  ])
})

test('changesToInputs skips cells that did not change', () => {
  const changes: CellChange[] = [
    [0, 0, 'same', 'same'],
    [0, 1, '', null],
  ]
  expect(changesToInputs(changes, 'edit')).toEqual([])
})

test('changesToInputs sends a whole paste as one batch', () => {
  const changes: CellChange[] = [
    [0, 0, '', 'a'],
    [0, 1, '', 'b'],
    [1, 0, '', 'c'],
  ]
  expect(changesToInputs(changes, 'CopyPaste.paste')).toHaveLength(3)
})

test('changesToInputs ignores loads and non-user writes', () => {
  const changes: CellChange[] = [[0, 0, '', 'a']]
  expect(changesToInputs(null, 'loadData')).toEqual([])
  expect(changesToInputs(changes, 'loadData')).toEqual([])
  expect(changesToInputs(changes, 'updateData')).toEqual([])
  expect(changesToInputs(changes, 'jqlCount')).toEqual([])
})

test('changesToInputs saves edits to JQL cells as manual text', () => {
  const changes: CellChange[] = [[2, 3, '53', 'Updated value']]
  expect(changesToInputs(changes, 'edit')).toEqual([
    { rowIdx: 2, colIdx: 3, kind: 'manual', value: 'Updated value' },
  ])
})

test.each([
  ['A1', 0, 0],
  ['Z200', 199, 25],
  ['AA1', 0, 26],
  ['AZ12', 11, 51],
  ['BA2', 1, 52],
])('refresh reference %s maps to row %i, column %i', (reference, rowIdx, colIdx) => {
  expect(cellReferenceToPosition(reference)).toEqual({ rowIdx, colIdx })
})

test.each(['', 'A0', 'A-1', '1A', 'a1', 'A1extra', ' A1', 'A1.5', 'A999999999999999999']) (
  'ignores malformed refresh reference %s',
  (reference) => expect(cellReferenceToPosition(reference)).toBeNull(),
)

test.each(['jql-result', 'refresh'])('%s display writes never overwrite saved query definitions', (source) => {
  const changes: CellChange[] = [[0, 0, 'JQL: status = Done', 7]]
  expect(changesToInputs(changes, source)).toEqual([])
  expect(changesToInputs([[0, 0, 7, '#ERROR: Invalid query']], source)).toEqual([])
})

test('columnLabel matches the grid headers', () => {
  expect([0, 25, 26, 51, 52, 701, 702].map(columnLabel)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA'])
})

test('positionToReference names a cell the way a spreadsheet does', () => {
  expect(positionToReference({ rowIdx: 3, colIdx: 2 })).toBe('C4')
  expect(positionToReference({ rowIdx: 3, colIdx: 27 })).toBe('AB4')
})
