import { expect, test } from 'vitest'
import type { CellChange } from 'handsontable'
import type { FromJiraRow } from '../../shared/api'
import { changesToRenames, changesToRowInputs, columnHeaders, formulaBarCell, hasCustomValues, nextColumnName, rowCellAt, rowsToData, uniqueColumnName } from '@/features/jira-table/table'

const issue = (id: string, inputs: FromJiraRow['inputs'] = {}): FromJiraRow => ({
  rowKey: `issue:${id}`,
  jiraValues: { issueId: id, key: `MSD-${id}`, summary: `Issue ${id}`, status: 'To Do', assignee: null, issueType: 'Task', priority: 'Medium' },
  inputs,
})
const notes = { id: 'custom:n', name: 'Notes' }
const extra = { id: 'custom:e', name: 'Extra' }
// what one typed value on issue 7's row (row 3, under issue 1) saves as
const typed = (text: string, rows = [issue('1'), issue('7')], columns = [notes, extra]) =>
  changesToRowInputs([[2, 7, '', text]], 'edit', rows, columns)[0]?.value ?? null

test('row 1 names the columns, then one row per issue: Jira fields then custom values', () => {
  expect(columnHeaders([notes])).toEqual(['Key', 'Summary', 'Status', 'Assignee', 'Type', 'Priority', 'Notes'])
  expect(rowsToData([issue('1', { 'custom:n': 'hi' })], [notes])).toEqual([
    ['Key', 'Summary', 'Status', 'Assignee', 'Type', 'Priority', 'Notes'],
    ['MSD-1', 'Issue 1', 'To Do', '', 'Task', 'Medium', 'hi'],
  ])
})

test('only user edits to custom cells become row inputs, keyed by issue not position', () => {
  const rows = [issue('7'), issue('9')]
  const changes: CellChange[] = [[2, 6, '', 'note'], [1, 1, 'Issue 7', 'edited'], [1, 6, 'old', ''], [0, 6, 'Notes', 'x']]
  expect(changesToRowInputs(changes, 'edit', rows, [notes])).toEqual([
    { rowKey: 'issue:9', columnKey: 'custom:n', value: 'note' },
    { rowKey: 'issue:7', columnKey: 'custom:n', value: null },
  ])
  expect(changesToRowInputs(changes, 'loadData', rows, [notes])).toEqual([])
})

test('formula refs save by issue and column, so they follow the cell when Jira reorders rows', () => {
  const saved = typed('=C3&"!"&G2')
  expect(saved).toBe('={{jira:status@issue:7}}&"!"&{{custom:n@issue:1}}')
  // a new issue lands on top: issue 7 is now row 4, issue 1 row 3
  const data = rowsToData([issue('new'), issue('1'), issue('7', { 'custom:e': saved })], [notes, extra])
  expect(data[3][7]).toBe('=C4&"!"&G3')
})

test('ranges, $ markers and the name row keep their place', () => {
  const saved = typed('=SUM($G$2:G3)&H1')
  expect(rowsToData([issue('1'), issue('7', { 'custom:e': saved })], [notes, extra])[2][7]).toBe('=SUM($G$2:G3)&H1')
})

test('a ref to a deleted column or an issue that left the filter is #REF!, like a normal sheet', () => {
  const saved = typed('=G2+SUM(G2:G3)')
  expect(rowsToData([issue('7', { 'custom:e': saved })], [notes, extra])[1][7]).toBe('=#REF!+SUM(#REF!)')
  expect(rowsToData([issue('1'), issue('7', { 'custom:e': saved })], [extra])[2][6]).toBe('=#REF!+SUM(#REF!)')
})

test('a column inserted before a ref moves it right', () => {
  const saved = typed('=G3')
  const inserted = { id: 'custom:x', name: 'New' }
  expect(rowsToData([issue('1'), issue('7', { 'custom:e': saved })], [inserted, notes, extra])[2][8]).toBe('=H3')
})

test('quoted text, plain values and refs outside the table are left as typed', () => {
  expect(typed('="G2"&Z500&LOG10(100)')).toBe('="G2"&Z500&LOG10(100)')
  expect(typed('G2 is a note')).toBe('G2 is a note')
})

test('custom values count only when something is filled in', () => {
  expect(hasCustomValues([issue('1', { 'custom:n': null })])).toBe(false)
  expect(hasCustomValues([issue('1'), issue('2', { 'custom:n': 'x' })])).toBe(true)
})

test('new columns take the first free Column1, Column2… name', () => {
  expect(nextColumnName([])).toBe('Column1')
  expect(nextColumnName([{ id: 'a', name: 'Column1' }, { id: 'b', name: 'Column3' }])).toBe('Column2')
})

test('typing in a custom column\'s name cell renames it; Jira names and plain cells don\'t', () => {
  const changes: CellChange[] = [[0, 6, 'Notes', 'Comments'], [0, 1, 'Summary', 'x'], [1, 6, '', 'value'], [0, 7, 'Extra', 'Extra']]
  expect(changesToRenames(changes, 'edit', [notes, extra])).toEqual([{ columnKey: 'custom:n', name: 'Comments' }])
  expect(changesToRenames(changes, 'loadData', [notes, extra])).toEqual([])
})

test('a rename to a name already in use gets the next number, like Excel', () => {
  expect(uniqueColumnName('  Comments ', [notes, extra], 'custom:n')).toBe('Comments')
  expect(uniqueColumnName('extra', [notes, extra], 'custom:n')).toBe('extra2')
  expect(uniqueColumnName('key', [notes], 'custom:n')).toBe('key2')
  expect(uniqueColumnName('Notes', [notes], 'custom:n')).toBe('Notes')
})

test('the formula bar shows a custom cell\'s formula and can\'t edit Jira columns', () => {
  const data = rowsToData([issue('1', { 'custom:n': '=G1&"!"' })], [notes])

  expect(formulaBarCell(data, { rowIdx: 1, colIdx: 6 })).toEqual({ text: '=G1&"!"', isReadOnly: false })
  expect(formulaBarCell(data, { rowIdx: 0, colIdx: 6 })).toEqual({ text: 'Notes', isReadOnly: false })
  expect(formulaBarCell(data, { rowIdx: 1, colIdx: 0 })).toEqual({ text: 'MSD-1', isReadOnly: true })
  // a remembered cell below the last issue shows nothing
  expect(formulaBarCell(data, { rowIdx: 9, colIdx: 6 }).text).toBe('')
})

test('an edit that clears a custom cell saves null, and an unchanged edit saves nothing', () => {
  const rows = [issue('7')]
  expect(changesToRowInputs([[1, 6, 'old', '']], 'edit', rows, [notes])).toEqual([
    { rowKey: 'issue:7', columnKey: 'custom:n', value: null },
  ])
  expect(changesToRowInputs([[1, 6, 'same', 'same']], 'edit', rows, [notes])).toEqual([])
  expect(changesToRowInputs(null, 'edit', rows, [notes])).toEqual([])
})

test('a rename needs the name row: an edit to an issue row never renames', () => {
  expect(changesToRenames([[1, 6, 'Notes', 'Comments']], 'edit', [notes])).toEqual([])
  expect(changesToRenames(null, 'edit', [notes])).toEqual([])
})

test('only custom cells on issue rows have keys to format by', () => {
  const rows = [issue('7'), issue('9')]
  expect(rowCellAt(rows, [notes], { rowIdx: 2, colIdx: 6 })).toEqual({ rowKey: 'issue:9', columnKey: 'custom:n' })
  expect(rowCellAt(rows, [notes], { rowIdx: 0, colIdx: 6 })).toBeNull() // the name row
  expect(rowCellAt(rows, [notes], { rowIdx: 1, colIdx: 2 })).toBeNull() // Status, a Jira column
  expect(rowCellAt(rows, [notes], { rowIdx: 3, colIdx: 6 })).toBeNull() // past the last issue
})
