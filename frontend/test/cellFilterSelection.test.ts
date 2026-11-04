import { expect, test, vi } from 'vitest'
import { createCellState } from '@/features/grid/cellState'
import { createSaveQueue } from '@/features/grid/saveQueue'
import type { CellInput } from '@/features/grid/types'
import { EMPTY_FILTER, countActiveFields } from '@/features/jira-query/fields'
import { buildFilterJql, parseFilterJql } from '@/features/jira-query/jql'
import type { FilterState } from '@/features/jira-query/types'
import { createQueryController } from '@/features/jira-query/useCellQuery'

vi.mock('@/api/queries', () => ({ runQuery: vi.fn(async () => ({ value: 3 })) }))

const filter: FilterState = {
  fields: [...EMPTY_FILTER.fields, 'priority'],
  selected: {
    assignee: [{ value: 'currentUser()', label: 'Current user' }, { value: 'abc123', label: 'Ada' }],
    labels: [{ value: 'a"b\\c', label: 'a"b\\c' }],
    priority: [{ value: 'High', label: 'High' }],
  },
  metric: 'count',
}

test('parseFilterJql reads back what buildFilterJql writes', () => {
  const parsed = parseFilterJql(buildFilterJql(filter), 'count')!
  expect(parsed.fields).toEqual(filter.fields)
  expect(parsed.selected.assignee).toEqual([{ value: 'currentUser()', label: 'Current user' }, { value: 'abc123', label: 'abc123' }])
  expect(parsed.selected.labels).toEqual(filter.selected.labels)
  expect(countActiveFields(parsed)).toBe(3)
  expect(parseFilterJql('', null)).toEqual({ ...EMPTY_FILTER })
})

function setup() {
  const queue = createSaveQueue(async (inputs: CellInput[]) => ({ results: inputs.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true as const })) }))
  const cells = createCellState([['', 'hello', '5']], new Map([['0:2', { jql: 'status IN ("Done")', metric: 'storyPoints' as const }]]), queue)
  return { cells, controller: createQueryController(cells) }
}

test('selecting a cell loads its filters, or a blank filter for non-JQL cells', async () => {
  const { controller } = setup()
  controller.selectCell({ rowIdx: 0, colIdx: 2 })
  expect(controller.getSnapshot().filter.selected).toEqual({ status: [{ value: 'Done', label: 'Done' }] })
  expect(controller.getSnapshot().filter.metric).toBe('storyPoints')
  controller.selectCell({ rowIdx: 0, colIdx: 1 })
  expect(controller.getSnapshot().filter).toEqual(EMPTY_FILTER)
  controller.selectCell({ rowIdx: 0, colIdx: 0 })
  controller.changeFilter(filter)
  await controller.run({ rowIdx: 0, colIdx: 0 })
  controller.selectCell({ rowIdx: 0, colIdx: 1 })
  expect(countActiveFields(controller.getSnapshot().filter)).toBe(0)
  controller.selectCell({ rowIdx: 0, colIdx: 0 })
  expect(controller.getSnapshot().filter).toEqual(filter)
})

test('re-selecting the same unchanged cell keeps unsaved edits and does not notify', () => {
  const { controller } = setup()
  controller.selectCell({ rowIdx: 0, colIdx: 0 })
  controller.changeFilter(filter)
  const listener = vi.fn()
  controller.subscribe(listener)
  controller.selectCell({ rowIdx: 0, colIdx: 0 })
  expect(listener).not.toHaveBeenCalled()
  expect(controller.getSnapshot().filter).toEqual(filter)
})

test('selecting a cell loads its JQL, or an empty string for non-JQL cells', async () => {
  const { controller } = setup()
  controller.selectCell({ rowIdx: 0, colIdx: 2 })
  expect(controller.getSnapshot().jql).toBe('status IN ("Done")')
  controller.selectCell({ rowIdx: 0, colIdx: 1 })
  expect(controller.getSnapshot().jql).toBe('')
  controller.selectCell({ rowIdx: 0, colIdx: 0 })
  controller.changeJql('project = X ORDER BY key')
  await controller.run({ rowIdx: 0, colIdx: 0 }, 'project = X ORDER BY key', 'count')
  controller.selectCell({ rowIdx: 0, colIdx: 1 })
  controller.selectCell({ rowIdx: 0, colIdx: 0 })
  expect(controller.getSnapshot().jql).toBe('project = X ORDER BY key')
  expect(countActiveFields(controller.getSnapshot().filter)).toBe(0)
})
