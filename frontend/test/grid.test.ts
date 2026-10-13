import { test, expect } from 'vitest'
import type { CellChange } from 'handsontable'
import { cellsToGrid, changesToInputs } from '../src/sheet/grid'
import type { Cell } from '../src/sheet/types'

const base = {
  sheetId: 's1',
  isBold: false,
  isItalic: false,
  fontSize: null,
  fontColor: null,
  version: 1,
  updatedBy: null,
  updatedAt: '2026-10-13T00:00:00Z',
}

const noJql = () => false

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
    { ...base, rowIdx: 2, colIdx: 3, kind: 'jql', value },
  ])
  expect(data[2][3]).toBe('JQL: status = Done')
  expect(jql.get('2:3')).toEqual(value)
})

test('cellsToGrid skips cells outside the grid', () => {
  const { data } = cellsToGrid([
    { ...base, rowIdx: 200, colIdx: 0, kind: 'manual', value: 'x' },
  ])
  expect(data).toHaveLength(200)
})

test('changesToInputs saves typed values as manual text', () => {
  const changes: CellChange[] = [[0, 0, '', 'hi']]
  expect(changesToInputs(changes, 'edit', noJql)).toEqual([
    { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'hi' },
  ])
})

test('changesToInputs turns numbers into text', () => {
  const changes: CellChange[] = [[1, 2, '', 7]]
  expect(changesToInputs(changes, 'edit', noJql)).toEqual([
    { rowIdx: 1, colIdx: 2, kind: 'manual', value: '7' },
  ])
})

test('changesToInputs clears a cell for null and empty string', () => {
  const changes: CellChange[] = [
    [0, 0, 'a', null],
    [0, 1, 'b', ''],
  ]
  expect(changesToInputs(changes, 'edit', noJql)).toEqual([
    { rowIdx: 0, colIdx: 0, kind: 'empty', value: null },
    { rowIdx: 0, colIdx: 1, kind: 'empty', value: null },
  ])
})

test('changesToInputs skips cells that did not change', () => {
  const changes: CellChange[] = [
    [0, 0, 'same', 'same'],
    [0, 1, '', null],
  ]
  expect(changesToInputs(changes, 'edit', noJql)).toEqual([])
})

test('changesToInputs sends a whole paste as one batch', () => {
  const changes: CellChange[] = [
    [0, 0, '', 'a'],
    [0, 1, '', 'b'],
    [1, 0, '', 'c'],
  ]
  expect(changesToInputs(changes, 'CopyPaste.paste', noJql)).toHaveLength(3)
})

test('changesToInputs ignores loads and non-user writes', () => {
  const changes: CellChange[] = [[0, 0, '', 'a']]
  expect(changesToInputs(null, 'loadData', noJql)).toEqual([])
  expect(changesToInputs(changes, 'loadData', noJql)).toEqual([])
  expect(changesToInputs(changes, 'updateData', noJql)).toEqual([])
  expect(changesToInputs(changes, 'jqlCount', noJql)).toEqual([])
})

test('changesToInputs never saves over a jql cell', () => {
  const changes: CellChange[] = [
    [2, 3, 'JQL: status = Done', '53'],
    [2, 4, '', 'ok'],
  ]
  const isJql = (row: number, col: number) => row === 2 && col === 3
  expect(changesToInputs(changes, 'edit', isJql)).toEqual([
    { rowIdx: 2, colIdx: 4, kind: 'manual', value: 'ok' },
  ])
})
