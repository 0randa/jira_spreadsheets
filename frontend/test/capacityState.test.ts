import { expect, test, vi } from 'vitest'
import type { GetSheetResponse, RowInputFormat, SprintCapacityRow } from '../../shared/api'
import { createCapacityState } from '@/features/capacity/capacityState'

vi.mock('@/api/capacity', () => ({
  saveRowInputs: vi.fn(async () => ({ saved: 1 })),
  addCustomColumn: vi.fn(), deleteCustomColumn: vi.fn(), renameCustomColumn: vi.fn(),
}))

/**
 * A capacity getSheet reply with one person.
 *
 * @param formats that person's saved formatting
 * @returns the reply
 */
const response = (formats: Record<string, RowInputFormat> = {}): GetSheetResponse => {
  const alice: SprintCapacityRow = {
    rowKey: 'assignee:alice',
    jiraValues: { name: 'Alice', allocatedHours: 3, hasMissingEstimates: false },
    inputs: {},
    formats,
  }
  return {
    sheet: { id: 's1', name: 'Sprint 1', type: 'sprint_capacity', order: 0 },
    config: { sprintId: 1, customColumns: [] },
    columnWidths: {}, cells: [], rows: [alice],
  }
}

test('colour, fill, align and borders show at once and a matching reload keeps the table', () => {
  const format: RowInputFormat = {
    fontColor: '#FF0000',
    fillColor: '#FFFF00',
    hAlign: 'center',
    borders: { top: { color: '#000000', style: 'thin' } },
  }
  const capacity = createCapacityState('s1', response())

  capacity.setInputs([{ rowKey: 'assignee:alice', columnKey: 'available_hours', format }])
  expect(capacity.getSnapshot().rows[0].formats).toEqual({ available_hours: format })

  // the server's copy of the same formatting doesn't rebuild the table
  capacity.applyServer(response({ available_hours: format }))
  expect(capacity.getSnapshot().version).toBe(0)
})
