import { expect, test } from 'vitest'
import type { CellChange } from 'handsontable'
import type { FromJiraRow } from '../../shared/api'
import { changesToRowInputs, columnHeaders, hasCustomValues, rowsToData } from '@/features/jira-table/table'

const issue = (id: string, inputs: FromJiraRow['inputs'] = {}): FromJiraRow => ({
  rowKey: `issue:${id}`,
  jiraValues: { issueId: id, key: `MSD-${id}`, summary: `Issue ${id}`, status: 'To Do', assignee: null, issueType: 'Task', priority: 'Medium' },
  inputs,
})
const notes = { id: 'custom:n', name: 'Notes' }

test('rows show the Jira fields then each custom value; headers follow the same order', () => {
  expect(columnHeaders([notes])).toEqual(['Key', 'Summary', 'Status', 'Assignee', 'Type', 'Priority', 'Notes'])
  expect(rowsToData([issue('1', { 'custom:n': 'hi' })], [notes]))
    .toEqual([['MSD-1', 'Issue 1', 'To Do', '', 'Task', 'Medium', 'hi']])
})

test('only user edits to custom columns become row inputs, keyed by issue not position', () => {
  const rows = [issue('7'), issue('9')]
  const changes: CellChange[] = [[1, 6, '', 'note'], [0, 1, 'Issue 7', 'edited'], [0, 6, 'old', '']]
  expect(changesToRowInputs(changes, 'edit', rows, [notes])).toEqual([
    { rowKey: 'issue:9', columnKey: 'custom:n', value: 'note' },
    { rowKey: 'issue:7', columnKey: 'custom:n', value: null },
  ])
  expect(changesToRowInputs(changes, 'loadData', rows, [notes])).toEqual([])
})

test('custom values count only when something is filled in', () => {
  expect(hasCustomValues([issue('1', { 'custom:n': null })])).toBe(false)
  expect(hasCustomValues([issue('1'), issue('2', { 'custom:n': 'x' })])).toBe(true)
})
