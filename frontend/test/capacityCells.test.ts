import { expect, test } from 'vitest'
import type { SprintCapacityRow } from '../../shared/api'
import { formulaBarCell, missingEstimateHint, sprintLabel, summariseTickets } from '@/features/capacity/capacityCells'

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

test('the formula bar shows a saved formula with A1 refs', () => {
  const saved = { ...ana, inputs: { ...ana.inputs, 'custom:n': '={{available_hours@user:ana}}*2' } }
  expect(formulaBarCell([saved], [notes], { rowIdx: 1, colIdx: 5 }).text).toBe('=B2*2')
})

test('the sprint label uses the saved name, or the id on older sheets', () => {
  expect(sprintLabel({ sprintId: 7, sprintName: 'Sprint 2' })).toBe('Sprint 2')
  expect(sprintLabel({ sprintId: 7 })).toBe('Sprint ID 7')
  expect(sprintLabel({ jql: '', editorMode: 'basic' })).toBe('')
  expect(sprintLabel(undefined)).toBe('')
})

/** Cassie's Jira values with the given hours and counts. */
const cassie = (allocatedHours: number, issueCount?: number, missingEstimateCount?: number) => ({
  name: 'Cassie', allocatedHours, hasMissingEstimates: true, issueCount, missingEstimateCount,
})

test('the missing-estimate hint names the person and counts their issues', () => {
  expect(missingEstimateHint(cassie(4, 5, 2))).toBe(
    "2 of Cassie's 5 issues in this sprint have no Original Estimate, so 4 hrs only counts the other 3. Add estimates in Jira to include them.")
  expect(missingEstimateHint(cassie(4, 5, 1))).toBe(
    "1 of Cassie's 5 issues in this sprint has no Original Estimate, so 4 hrs only counts the other 4. Add estimates in Jira to include them.")
})

test('the hint says hours can\'t be worked out when nothing is estimated', () => {
  expect(missingEstimateHint(cassie(0, 3, 3))).toBe(
    "None of Cassie's 3 issues in this sprint have an Original Estimate, so their hours can't be worked out. Add estimates in Jira to include them.")
  expect(missingEstimateHint(cassie(0, 1, 1))).toBe(
    "Cassie's only issue in this sprint has no Original Estimate, so their hours can't be worked out. Add estimates in Jira to include them.")
})

test('rows saved before the counts existed still get a per-person hint', () => {
  expect(missingEstimateHint(cassie(4))).toBe(
    "Some of Cassie's issues in this sprint have no Original Estimate, so 4 hrs only counts the estimated ones. Refresh Jira data to see how many.")
  expect(missingEstimateHint(cassie(0))).toBe(
    "Cassie's issues in this sprint have no Original Estimate, so their hours can't be worked out. Add estimates in Jira to include them.")
})

test('no hint when every issue is estimated', () => {
  expect(missingEstimateHint({ name: 'Ana', allocatedHours: 6, hasMissingEstimates: false, issueCount: 2, missingEstimateCount: 0 })).toBe('')
})

test('ticket summary adds up per-person counts and the unassigned ones', () => {
  const withCount = (issueCount: number): SprintCapacityRow => ({
    ...ana,
    jiraValues: { ...ana.jiraValues, issueCount },
  })
  const summary = summariseTickets([withCount(2), withCount(3)], 4)
  expect(summary).toEqual({ assignedTickets: 5, countsKnown: true, totalTickets: 9 })
})

test('ticket summary says counts are unknown for rows saved before counts existed', () => {
  expect(summariseTickets([ana], 0).countsKnown).toBe(false)
})
