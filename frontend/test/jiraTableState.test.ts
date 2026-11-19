import { beforeEach, expect, test, vi } from 'vitest'
import type { FromJiraRow, GetSheetResponse } from '../../shared/api'
import { createTableState } from '@/features/jira-table/tableState'
import { addCustomColumn, deleteCustomColumn, renameCustomColumn, saveRowInputs, setFromJiraFilter } from '@/api/jiraSheets'
import { getSheet } from '@/api/sheets'
import { refreshSheet } from '@/api/sync'

vi.mock('@/api/jiraSheets', () => ({ setFromJiraFilter: vi.fn(), saveRowInputs: vi.fn(), addCustomColumn: vi.fn(),
  renameCustomColumn: vi.fn(), deleteCustomColumn: vi.fn() }))
vi.mock('@/api/sheets', () => ({ getSheet: vi.fn() }))
vi.mock('@/api/sync', () => ({ refreshSheet: vi.fn() }))

const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
const issue = (id: string, inputs: FromJiraRow['inputs'] = {}): FromJiraRow => ({
  rowKey: `issue:${id}`,
  jiraValues: { issueId: id, key: `MSD-${id}`, summary: `Issue ${id}`, status: 'To Do', assignee: null, issueType: 'Task', priority: 'Medium' },
  inputs,
})
const notes = { id: 'custom:n', name: 'Notes' }
const response = (rows: FromJiraRow[], jql = ''): GetSheetResponse => ({
  sheet: { id: 's1', name: 'Sheet 1', type: 'from_jira', order: 0 },
  config: { jql, editorMode: 'basic', customColumns: [notes] },
  columnWidths: {}, cells: [], rows,
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(yes => { resolve = yes })
  return { promise, resolve }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(saveRowInputs).mockResolvedValue({ saved: 1 })
})

test('edits save in order; an edit made mid-save goes out in the next batch', async () => {
  const first = deferred<{ saved: number }>()
  vi.mocked(saveRowInputs).mockReturnValueOnce(first.promise)
  const table = createTableState('s1', response([issue('1')]))
  table.edit([{ rowKey: 'issue:1', columnKey: 'custom:n', value: 'a' }])
  table.edit([{ rowKey: 'issue:1', columnKey: 'custom:n', value: 'b' }])
  expect(saveRowInputs).toHaveBeenCalledTimes(1)
  expect(table.getSnapshot().saveStatus).toMatchObject({ saving: true, unsaved: true })
  first.resolve({ saved: 1 })
  await tick()
  expect(saveRowInputs).toHaveBeenLastCalledWith({ sheetId: 's1', inputs: [{ rowKey: 'issue:1', columnKey: 'custom:n', value: 'b' }] })
  await tick()
  expect(table.getSnapshot().saveStatus.unsaved).toBe(false)
  expect(table.getSnapshot().rows[0].inputs['custom:n']).toBe('b')
})

test('a failed save retries by itself, like Sprint Capacity', async () => {
  vi.useFakeTimers()
  try {
    vi.mocked(saveRowInputs).mockRejectedValueOnce(new Error('Sheet is busy. Please retry.'))
    const table = createTableState('s1', response([issue('1')]))
    table.edit([{ rowKey: 'issue:1', columnKey: 'custom:n', value: 'a' }])
    await tick()
    // still saving while it waits to resend, with no error yet
    expect(table.getSnapshot().saveStatus).toMatchObject({ saving: true, error: null })

    await vi.advanceTimersByTimeAsync(1000)
    expect(saveRowInputs).toHaveBeenCalledTimes(2)
    expect(table.getSnapshot().saveStatus.unsaved).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

test('a save that keeps failing shows its error, and retry sends it again', async () => {
  vi.useFakeTimers()
  try {
    vi.mocked(saveRowInputs).mockRejectedValue(new Error('Sheet is busy. Please retry.'))
    const table = createTableState('s1', response([issue('1')]))
    table.edit([{ rowKey: 'issue:1', columnKey: 'custom:n', value: 'a' }])
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000)
    expect(table.getSnapshot().saveStatus).toMatchObject({ error: 'Sheet is busy. Please retry.', retryable: true })

    vi.mocked(saveRowInputs).mockResolvedValue({ saved: 1 })
    table.retry()
    await tick()
    expect(saveRowInputs).toHaveBeenCalledTimes(6)
    expect(table.getSnapshot().saveStatus.error).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

test('a filter change waits for saves, then reloads the new rows', async () => {
  const save = deferred<{ saved: number }>()
  vi.mocked(saveRowInputs).mockReturnValueOnce(save.promise)
  vi.mocked(setFromJiraFilter).mockResolvedValue({ rowCount: 1, changed: true })
  vi.mocked(getSheet).mockResolvedValue(response([issue('5')], 'status = Done'))
  const table = createTableState('s1', response([issue('1')]))
  table.edit([{ rowKey: 'issue:1', columnKey: 'custom:n', value: 'a' }])
  const done = table.setFilter('status = Done', 'raw', true)
  await tick()
  expect(setFromJiraFilter).not.toHaveBeenCalled()
  save.resolve({ saved: 1 })
  await done
  expect(setFromJiraFilter).toHaveBeenCalledWith({ sheetId: 's1', jql: 'status = Done', editorMode: 'raw', confirmed: true })
  expect(table.getSnapshot()).toMatchObject({ jql: 'status = Done', busy: '', data: [['Key', 'Summary', 'Status', 'Assignee', 'Type', 'Priority', 'Notes'], ['MSD-5', 'Issue 5', 'To Do', '', 'Task', 'Medium', '']] })
})

test('a rejected filter rejects, keeps the rows and leaves the header message empty', async () => {
  vi.mocked(setFromJiraFilter).mockRejectedValue(new Error('The value \'x\' does not exist'))
  const table = createTableState('s1', response([issue('1')]))
  await expect(table.setFilter('status = x', 'raw')).rejects.toThrow('does not exist')
  expect(getSheet).not.toHaveBeenCalled()
  expect(table.getSnapshot()).toMatchObject({ jql: '', busy: '', message: '' })
  expect(table.getSnapshot().rows[0].rowKey).toBe('issue:1')
})

test('refresh failures keep the rows and show a message', async () => {
  vi.mocked(refreshSheet).mockRejectedValue(new Error('Jira is down'))
  const table = createTableState('s1', response([issue('1')]))
  await table.refresh()
  expect(getSheet).not.toHaveBeenCalled()
  expect(table.getSnapshot()).toMatchObject({ busy: '', message: 'Jira is down' })
})

test('insert adds one named column per selected column at its position, then reloads', async () => {
  const named = (...names: string[]) => names.map(name => ({ id: `custom:${name}`, name }))
  vi.mocked(addCustomColumn)
    .mockResolvedValueOnce({ customColumns: named('Column1', 'Notes') })
    .mockResolvedValueOnce({ customColumns: named('Column1', 'Column2', 'Notes') })
  vi.mocked(getSheet).mockResolvedValue(response([issue('1')]))
  const table = createTableState('s1', { ...response([issue('1')]), config: { jql: '', customColumns: named('Notes') } })
  await table.insertColumns(2, 0)
  expect(vi.mocked(addCustomColumn).mock.calls.map(([payload]) => payload)).toEqual([
    { sheetId: 's1', name: 'Column1', index: 0 },
    { sheetId: 's1', name: 'Column2', index: 1 },
  ])
  expect(getSheet).toHaveBeenCalledOnce()
})

test('delete removes every selected column, and reloads even if one fails', async () => {
  vi.mocked(deleteCustomColumn).mockResolvedValueOnce({ customColumns: [] }).mockRejectedValueOnce(new Error('Sheet is busy. Please retry.'))
  vi.mocked(getSheet).mockResolvedValue(response([issue('1')]))
  const table = createTableState('s1', response([issue('1', { 'custom:n': 'hi' })]))
  await expect(table.deleteColumns(['custom:a', 'custom:b'])).resolves.toBeUndefined() // the header shows why
  expect(vi.mocked(deleteCustomColumn).mock.calls.map(([payload]) => payload.columnKey)).toEqual(['custom:a', 'custom:b'])
  expect(getSheet).toHaveBeenCalledOnce()
  expect(table.getSnapshot()).toMatchObject({ busy: '', message: 'Sheet is busy. Please retry.' })
})

test('renaming from the name row saves a unique name, then reloads the saved names', async () => {
  const extra = { id: 'custom:e', name: 'Extra' }
  vi.mocked(renameCustomColumn).mockResolvedValue({ customColumns: [{ ...notes, name: 'Extra2' }, extra] })
  vi.mocked(getSheet).mockResolvedValue(response([issue('1')]))
  const table = createTableState('s1', { ...response([issue('1')]), config: { jql: '', customColumns: [notes, extra] } })
  await table.renameColumns([{ columnKey: 'custom:n', name: 'Extra' }])
  expect(renameCustomColumn).toHaveBeenCalledExactlyOnceWith({ sheetId: 's1', columnKey: 'custom:n', name: 'Extra2' })
  expect(getSheet).toHaveBeenCalledOnce()
})

test('a blank rename or a failed one puts the saved name back', async () => {
  const table = createTableState('s1', response([issue('1')]))
  table.getSnapshot().data[0][6] = '' // what Handsontable shows after the user cleared the cell
  await table.renameColumns([{ columnKey: 'custom:n', name: '  ' }])
  expect(renameCustomColumn).not.toHaveBeenCalled()
  expect(table.getSnapshot().data[0][6]).toBe('Notes')

  vi.mocked(renameCustomColumn).mockRejectedValueOnce(new Error('Enter a column name of 1–255 characters.'))
  vi.mocked(getSheet).mockResolvedValue(response([issue('1')]))
  await expect(table.renameColumns([{ columnKey: 'custom:n', name: 'x'.repeat(300) }])).resolves.toBeUndefined()
  expect(getSheet).toHaveBeenCalledOnce()
  expect(table.getSnapshot()).toMatchObject({ busy: '', message: 'Enter a column name of 1–255 characters.' })
})

test('a remote change reloads, but never over a local edit made since it started', async () => {
  const table = createTableState('s1', response([issue('1')]))
  const load = deferred<GetSheetResponse>()
  vi.mocked(getSheet).mockReturnValueOnce(load.promise)
  const remote = table.remote()
  table.edit([{ rowKey: 'issue:1', columnKey: 'custom:n', value: 'mine' }])
  load.resolve(response([issue('1', { 'custom:n': 'theirs' })]))
  await remote
  expect(table.getSnapshot().rows[0].inputs['custom:n']).toBe('mine')

  await tick()
  vi.mocked(getSheet).mockResolvedValueOnce(response([issue('1', { 'custom:n': 'theirs' }), issue('2')]))
  await table.remote()
  expect(table.getSnapshot().rows.map(row => row.rowKey)).toEqual(['issue:1', 'issue:2'])
})

test('a remote change waits while the user is typing in the table', async () => {
  const table = createTableState('s1', response([issue('1')]))
  table.attach(() => true)
  vi.mocked(getSheet).mockResolvedValueOnce(response([issue('1'), issue('2')]))
  await table.remote()
  expect(table.getSnapshot().rows).toHaveLength(1)
})

test('a format and a value for the same cell both go out in the next batch, and the format shows at once', async () => {
  const first = deferred<{ saved: number }>()
  vi.mocked(saveRowInputs).mockReturnValueOnce(first.promise)
  const table = createTableState('s1', response([issue('1'), issue('2')]))
  table.edit([{ rowKey: 'issue:2', columnKey: 'custom:n', value: 'x' }])
  table.edit([{ rowKey: 'issue:1', columnKey: 'custom:n', value: 'a' }])
  table.format([{ rowKey: 'issue:1', columnKey: 'custom:n', format: { isBold: true } }])
  expect(table.getSnapshot().rows[0].formats).toEqual({ 'custom:n': { isBold: true } })
  first.resolve({ saved: 1 })
  await tick()
  expect(saveRowInputs).toHaveBeenLastCalledWith({ sheetId: 's1', inputs: [
    { rowKey: 'issue:1', columnKey: 'custom:n', value: 'a', format: { isBold: true } },
  ] })
})
