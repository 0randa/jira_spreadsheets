import { describe, expect, test } from 'vitest'
import type { SprintCapacityRow } from '../../shared/api'
import {
  AVAILABLE,
  REMAINING_COL,
  UTILISATION_COL,
  availableHoursInput,
  columnKeyAt,
  customColumnInput,
  formatAt,
  headerRename,
  isValidAvailableHours,
  rowValues,
} from '@/features/capacity/capacityCells'

const notes = { id: 'custom:n', name: 'Notes' }
const risk = { id: 'custom:r', name: 'Risk' }

/** Ana's row: 6 hrs allocated, 8 available, bold Available and italic Notes. */
const ana: SprintCapacityRow = {
  rowKey: 'user:ana',
  jiraValues: { name: 'Ana', allocatedHours: 6, hasMissingEstimates: false },
  inputs: { [AVAILABLE]: 8, 'custom:n': 'on leave Fri' },
  formats: { [AVAILABLE]: { isBold: true }, 'custom:n': { isItalic: true } },
}

/** A row whose Jira values have missing estimates, with the given hours. */
const unestimated = (allocatedHours: number): SprintCapacityRow => ({
  rowKey: 'user:cas',
  jiraValues: { name: 'Cassie', allocatedHours, hasMissingEstimates: true },
  inputs: {},
})

describe('rowValues Allocated (hrs) text', () => {
  test('shows plain hours when every issue is estimated', () => {
    expect(rowValues(ana, [notes])).toEqual(['Ana', 8, '6', '2', '75.0%', 'on leave Fri'])
  })

  test('warns when some estimates are missing', () => {
    expect(rowValues(unestimated(4.5), [])[2]).toBe('4.5 ⚠')
  })

  test('says there is no estimate when nothing is estimated', () => {
    expect(rowValues(unestimated(0), [])[2]).toBe('⚠ No estimate')
  })
})

describe('columnKeyAt', () => {
  test('gives the input key for Available (hrs) and custom columns', () => {
    expect(columnKeyAt([notes, risk], 1)).toBe(AVAILABLE)
    expect(columnKeyAt([notes, risk], 5)).toBe('custom:n')
    expect(columnKeyAt([notes, risk], 6)).toBe('custom:r')
  })

  test('gives null for Jira columns and columns past the last one', () => {
    expect(columnKeyAt([notes], 0)).toBeNull()
    expect(columnKeyAt([notes], 2)).toBeNull()
    expect(columnKeyAt([notes], 4)).toBeNull()
    expect(columnKeyAt([notes], 6)).toBeNull()
  })
})

describe('formatAt', () => {
  test('reads the saved format of editable cells', () => {
    expect(formatAt([ana], [notes], 1, 1)).toEqual({ isBold: true })
    expect(formatAt([ana], [notes], 1, 5)).toEqual({ isItalic: true })
  })

  test('has nothing for the header row, Jira columns or missing rows', () => {
    expect(formatAt([ana], [notes], 0, 1)).toBeUndefined()
    expect(formatAt([ana], [notes], 1, 3)).toBeUndefined()
    expect(formatAt([ana], [notes], 2, 1)).toBeUndefined()
    expect(formatAt([unestimated(1)], [notes], 1, 1)).toBeUndefined()
  })
})

describe('isValidAvailableHours', () => {
  test('allows blank, zero and positive numbers', () => {
    expect(isValidAvailableHours(null)).toBe(true)
    expect(isValidAvailableHours('')).toBe(true)
    expect(isValidAvailableHours(0)).toBe(true)
    expect(isValidAvailableHours('7.5')).toBe(true)
  })

  test('rejects negative and non-numeric hours', () => {
    expect(isValidAvailableHours(-1)).toBe(false)
    expect(isValidAvailableHours('-0.5')).toBe(false)
    expect(isValidAvailableHours('lots')).toBe(false)
    expect(isValidAvailableHours(Infinity)).toBe(false)
  })
})

describe('availableHoursInput', () => {
  test('saves the hours and fills in Remaining and Utilisation', () => {
    expect(availableHoursInput(ana, 1, '10')).toEqual({
      input: { rowKey: 'user:ana', columnKey: AVAILABLE, value: 10 },
      updates: [[1, REMAINING_COL, '4'], [1, UTILISATION_COL, '60.0%']],
    })
  })

  test('clearing the cell saves null and blanks the derived cells', () => {
    expect(availableHoursInput(ana, 3, '')).toEqual({
      input: { rowKey: 'user:ana', columnKey: AVAILABLE, value: null },
      updates: [[3, REMAINING_COL, ''], [3, UTILISATION_COL, '']],
    })
    expect(availableHoursInput(ana, 3, null)?.input.value).toBeNull()
  })

  test('zero hours shows a dash for Utilisation', () => {
    expect(availableHoursInput(ana, 1, 0)?.updates).toEqual([
      [1, REMAINING_COL, '-6'],
      [1, UTILISATION_COL, '—'],
    ])
  })

  test('ignores values that aren\'t numbers', () => {
    expect(availableHoursInput(ana, 1, 'lots')).toBeNull()
    expect(availableHoursInput(ana, 1, Infinity)).toBeNull()
  })
})

describe('headerRename', () => {
  test('saves a new name typed as is', () => {
    expect(headerRename([notes, risk], notes, 'Comments')).toEqual({ shownName: null, newName: 'Comments' })
  })

  test('trims spaces, showing and saving the trimmed name', () => {
    expect(headerRename([notes], notes, '  Comments ')).toEqual({ shownName: 'Comments', newName: 'Comments' })
  })

  test('only tidies the header when the trimmed name is unchanged', () => {
    expect(headerRename([notes], notes, ' Notes ')).toEqual({ shownName: 'Notes', newName: null })
    expect(headerRename([notes], notes, 'Notes')).toEqual({ shownName: null, newName: null })
  })

  test('a change of case alone still saves', () => {
    expect(headerRename([notes], notes, 'NOTES')).toEqual({ shownName: null, newName: 'NOTES' })
  })

  test('blank names put the old name back', () => {
    expect(headerRename([notes], notes, '')).toEqual({ shownName: 'Notes', newName: null })
    expect(headerRename([notes], notes, '   ')).toEqual({ shownName: 'Notes', newName: null })
    expect(headerRename([notes], notes, null)).toEqual({ shownName: 'Notes', newName: null })
  })

  test('names another column has, in any case, put the old name back', () => {
    expect(headerRename([notes, risk], notes, 'risk')).toEqual({ shownName: 'Notes', newName: null })
    expect(headerRename([notes, risk], notes, 'Assignee')).toEqual({ shownName: 'Notes', newName: null })
    expect(headerRename([notes, risk], notes, 'available (HRS)')).toEqual({ shownName: 'Notes', newName: null })
  })
})

describe('customColumnInput', () => {
  test('saves typed text under the column id', () => {
    expect(customColumnInput(ana, notes, 'remote')).toEqual({ rowKey: 'user:ana', columnKey: 'custom:n', value: 'remote' })
    expect(customColumnInput(ana, notes, 3)).toEqual({ rowKey: 'user:ana', columnKey: 'custom:n', value: '3' })
  })

  test('clearing the cell saves null', () => {
    expect(customColumnInput(ana, notes, '')).toEqual({ rowKey: 'user:ana', columnKey: 'custom:n', value: null })
    expect(customColumnInput(ana, notes, null)).toEqual({ rowKey: 'user:ana', columnKey: 'custom:n', value: null })
  })
})
