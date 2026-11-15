import { expect, test } from 'vitest'
import type { SprintCapacityRow } from '../../shared/api'
import { formulaBarCell, sprintLabel } from '@/features/capacity/capacityCells'

const ana: SprintCapacityRow = {
  rowKey: 'user:ana',
  jiraValues: { name: 'Ana', allocatedHours: 6, hasMissingEstimates: false },
  inputs: { available_hours: 8, 'custom:n': '=B2-C2' },
}
const notes = { id: 'custom:n', name: 'Notes' }

test('the formula bar can edit Available hours and custom columns, not Jira values', () => {
  const cell = (rowIdx: number, colIdx: number) => formulaBarCell([ana], [notes], { rowIdx, colIdx })

  expect(cell(1, 1)).toEqual({ text: '8', isReadOnly: false })
  expect(cell(1, 5)).toEqual({ text: '=B2-C2', isReadOnly: false })
  expect(cell(1, 0)).toEqual({ text: 'Ana', isReadOnly: true })
  expect(cell(1, 3)).toEqual({ text: '2', isReadOnly: true })
  // row 1 names the columns; only custom ones can be renamed
  expect(cell(0, 1)).toEqual({ text: 'Available (hrs)', isReadOnly: true })
  expect(cell(0, 5)).toEqual({ text: 'Notes', isReadOnly: false })
  // a remembered cell below the last person
  expect(cell(4, 5)).toEqual({ text: '', isReadOnly: true })
})

test('the sprint label uses the saved name, or the id on older sheets', () => {
  expect(sprintLabel({ sprintId: 7, sprintName: 'Sprint 2' })).toBe('Sprint 2')
  expect(sprintLabel({ sprintId: 7 })).toBe('Sprint ID 7')
  expect(sprintLabel({ jql: '', editorMode: 'basic' })).toBe('')
  expect(sprintLabel(undefined)).toBe('')
})
