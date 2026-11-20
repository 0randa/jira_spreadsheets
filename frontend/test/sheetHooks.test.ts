// React test renderer and Vitest: mount hooks and control asynchronous requests
import { createElement } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Shared API contracts: response shapes for the mocked backend operations
import type { GetSheetResponse, RefreshSheetResponse, RunQueryResponse } from '../../shared/api'

// Frontend APIs and hooks: exercise loading, saving, refresh, and cell queries
import { saveCells } from '@/api/cells'
import { runQuery } from '@/api/queries'
import { getSheet, listSheets, markSheetSeen } from '@/api/sheets'
import { refreshSheet } from '@/api/sync'
import type { CellPosition, SpreadsheetGridHandle } from '@/features/grid/types'
import { METRIC_REQUIRED } from '@/features/jira-query/types'
import type { FilterState } from '@/features/jira-query/types'
import { useWorkbook } from '@/features/workbook/useWorkbook'
import { useSheet } from '@/features/grid/useSheet'
import { useSheetSync } from '@/features/grid/useSheetSync'
import { createCellState } from '@/features/grid/cellState'
import { createSaveQueue } from '@/features/grid/saveQueue'
import { EMPTY_FILTER } from '@/features/jira-query/fields'
import { useCellQuery } from '@/features/jira-query/useCellQuery'

vi.mock('@/api/sheets', () => ({ getSheet: vi.fn(), listSheets: vi.fn(), createSheet: vi.fn() , markSheetSeen: vi.fn(async () => ({ ok: true as const })) }))
vi.mock('@/api/cells', () => ({ saveCells: vi.fn() }))
vi.mock('@/api/queries', () => ({ runQuery: vi.fn() }))
vi.mock('@/api/sync', () => ({ refreshSheet: vi.fn() }))

const cleanups: (() => void)[] = []

function mountHook<T, P>(useValue: (props: P) => T, initialProps: P) {
  let value: T
  function Probe(props: { input: P }) {
    value = useValue(props.input)
    return null
  }
  let renderer: ReturnType<typeof create>
  act(() => { renderer = create(createElement(Probe, { input: initialProps })) })
  cleanups.push(() => act(() => renderer.unmount()))
  return {
    get current() { return value },
    rerender(input: P) {
      act(() => renderer.update(createElement(Probe, { input })))
    },
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const gridHandle = () => ({
  current: {
    isReady: vi.fn(() => true),
    commitEdit: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    getData: vi.fn(() => []),
    copy: vi.fn(),
    paste: vi.fn().mockResolvedValue(undefined),
    writeCell: vi.fn<SpreadsheetGridHandle['writeCell']>(),
    getSelectedRanges: vi.fn(() => []),
    recordUndo: vi.fn(),
  },
})

function cellState(grid: ReturnType<typeof gridHandle>, enqueue = vi.fn(), refreshQueries = false) {
  const data = Array.from({ length: 200 }, () => Array<string>(26).fill(''))
  const jql = new Map<string, { jql: string; metric: 'count' }>()
  if (refreshQueries) {
    jql.set('0:0', { jql: '', metric: 'count' })
    jql.set('199:25', { jql: 'bad', metric: 'count' })
  }
  const state = createCellState(data, jql, createSaveQueue(async inputs => {
    enqueue(inputs)
    return { results: inputs.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true })) }
  }))
  state.attach({
    write: (cells, source) => cells.forEach(({ input, display }) => grid.current.writeCell(
      { rowIdx: input.rowIdx, colIdx: input.colIdx }, display, source === 'refresh' ? 'refresh' : 'jql-result')),
    record: () => {},
  })
  return state
}

const count = (value: number): RunQueryResponse => ({ metric: 'count', value, approximate: true })
const emptySheet: GetSheetResponse = { sheet: { id: 's1', name: 'Sheet 1', type: 'blank', order: 0 }, cells: [] }
const doneFilter: FilterState = {
  ...EMPTY_FILTER, metric: 'count', selected: { status: [{ label: 'Done', value: 'Done' }] },
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listSheets).mockResolvedValue({ sheets: [emptySheet.sheet] })
  vi.mocked(markSheetSeen).mockResolvedValue({ ok: true })
})
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  vi.restoreAllMocks()
})

test('load failure can be retried; edits retain the loaded grid and save through the sheet queue', async () => {
  vi.mocked(getSheet).mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce(emptySheet)
  vi.mocked(saveCells).mockResolvedValue({ results: [{ rowIdx: 0, colIdx: 0, ok: true }] })
  const hook = mountHook(() => { const { session, workbook } = useWorkbook(); return useSheet(session, workbook) }, undefined)
  await act(async () => {})
  expect(hook.current.load).toEqual({ state: 'error', message: 'Unavailable' })

  await act(async () => { hook.current.retryLoad() })
  const loaded = hook.current.load
  expect(loaded.state).toBe('ready')
  await act(async () => { hook.current.onAfterChange([[0, 0, '', 'hello']], 'edit') })
  expect(hook.current.load).toBe(loaded)
  expect(saveCells).toHaveBeenCalledWith('s1', [{ rowIdx: 0, colIdx: 0, kind: 'manual', value: 'hello' }])
})

test('save errors remain visible until the retained batch is retried successfully', async () => {
  vi.mocked(getSheet).mockResolvedValue(emptySheet)
  vi.mocked(saveCells).mockRejectedValueOnce(new Error('Save unavailable'))
    .mockResolvedValueOnce({ results: [{ rowIdx: 0, colIdx: 0, ok: true }] })
  const hook = mountHook(() => { const { session, workbook } = useWorkbook(); return useSheet(session, workbook) }, undefined)
  await act(async () => {})
  await act(async () => { hook.current.onAfterChange([[0, 0, '', 'hello']], 'edit') })
  expect(hook.current.saveError).toBe('Save unavailable')
  await act(async () => { hook.current.retrySave() })
  expect(hook.current.saveError).toBeNull()
  expect(saveCells).toHaveBeenCalledTimes(2)
})

test('Basic query captures its destination and saves the definition with the count', async () => {
  const request = deferred<RunQueryResponse>()
  vi.mocked(runQuery).mockReturnValue(request.promise)
  const grid = gridHandle()
  const selected = { current: { rowIdx: 1, colIdx: 2 } as CellPosition | null }
  const enqueue = vi.fn()
  const cells = cellState(grid, enqueue)
  const hook = mountHook(() => useCellQuery(grid, selected, cells), undefined)
  act(() => hook.current.handleFilterChange(doneFilter))
  let operation!: Promise<void>
  act(() => { operation = hook.current.handleApplyFilter() })
  expect(hook.current.filterResult?.state).toBe('loading')
  selected.current = { rowIdx: 8, colIdx: 9 }
  await act(async () => { request.resolve(count(7)); await operation })
  expect(grid.current.writeCell).toHaveBeenCalledWith({ rowIdx: 1, colIdx: 2 }, '7', 'jql-result')
  expect(enqueue).toHaveBeenCalledWith([
    { rowIdx: 1, colIdx: 2, kind: 'jql', value: { jql: 'status IN ("Done")', metric: 'count' }, result: 7 },
  ])
})

test('changing Basic selections invalidates an outstanding result', async () => {
  const request = deferred<RunQueryResponse>()
  vi.mocked(runQuery).mockReturnValue(request.promise)
  const grid = gridHandle()
  const selected = { current: { rowIdx: 0, colIdx: 0 } }
  const enqueue = vi.fn()
  const cells = cellState(grid, enqueue)
  const hook = mountHook(() => useCellQuery(grid, selected, cells), undefined)
  act(() => hook.current.handleFilterChange(doneFilter))
  let operation!: Promise<void>
  act(() => { operation = hook.current.handleApplyFilter() })
  act(() => hook.current.handleFilterChange(EMPTY_FILTER))
  await act(async () => { request.resolve(count(7)); await operation })
  expect(grid.current.writeCell).not.toHaveBeenCalled()
  expect(enqueue).not.toHaveBeenCalled()
  expect(hook.current.filterResult).toBeNull()
})

test('Basic query without a metric reports an error and sends no request', async () => {
  const grid = gridHandle()
  const selected = { current: { rowIdx: 0, colIdx: 0 } }
  const enqueue = vi.fn()
  const cells = cellState(grid, enqueue)
  const hook = mountHook(() => useCellQuery(grid, selected, cells), undefined)

  await act(async () => { await hook.current.handleApplyFilter() })
  expect(runQuery).not.toHaveBeenCalled()
  expect(grid.current.writeCell).not.toHaveBeenCalled()
  expect(hook.current.filterResult).toEqual({ state: 'error', message: METRIC_REQUIRED })
})

test('empty Basic criteria run a project-wide count and save the query definition', async () => {
  vi.mocked(runQuery).mockResolvedValue(count(7))
  const grid = gridHandle()
  const selected = { current: { rowIdx: 0, colIdx: 0 } }
  const enqueue = vi.fn()
  const cells = cellState(grid, enqueue)
  const hook = mountHook(() => useCellQuery(grid, selected, cells), undefined)
  act(() => hook.current.handleFilterChange({ ...EMPTY_FILTER, metric: 'count' }))

  await act(async () => { await hook.current.handleApplyFilter() })
  expect(runQuery).toHaveBeenCalledWith({ metric: 'count', jql: '' })
  expect(grid.current.writeCell).toHaveBeenCalledWith(selected.current, '7', 'jql-result')
  expect(enqueue).toHaveBeenCalledWith([
    { rowIdx: 0, colIdx: 0, kind: 'jql', value: { jql: '', metric: 'count' }, result: 7 },
  ])
  expect(hook.current.filterResult).toEqual({
    state: 'success', result: count(7),
  })
})

test.each(['', ' \n\t '])('blank raw JQL %j cannot run a query or change a cell', async (jql) => {
  const grid = gridHandle()
  const selected = { current: { rowIdx: 0, colIdx: 0 } }
  const enqueue = vi.fn()
  const cells = cellState(grid, enqueue)
  const hook = mountHook(() => useCellQuery(grid, selected, cells), undefined)

  await expect(hook.current.handleRunJql(jql, 'count')).rejects.toThrow('Enter a JQL query before running it.')
  expect(runQuery).not.toHaveBeenCalled()
  expect(grid.current.writeCell).not.toHaveBeenCalled()
  expect(enqueue).not.toHaveBeenCalled()
})

test('both query paths require a selected cell; raw queries use the same explicit save path', async () => {
  vi.mocked(runQuery).mockResolvedValue(count(11))
  const grid = gridHandle()
  const selected = { current: null as CellPosition | null }
  const enqueue = vi.fn()
  const cells = cellState(grid, enqueue)
  const hook = mountHook(() => useCellQuery(grid, selected, cells), undefined)
  await act(async () => { await hook.current.handleApplyFilter() })
  expect(hook.current.filterResult).toEqual({ state: 'error', message: 'Select a spreadsheet cell first.' })
  await expect(hook.current.handleRunJql('status = Done', 'count')).rejects.toThrow('select a destination cell')
  expect(runQuery).not.toHaveBeenCalled()

  selected.current = { rowIdx: 3, colIdx: 4 }
  await act(async () => { await hook.current.handleRunJql('status = Done', 'count') })
  expect(runQuery).toHaveBeenCalledWith({ metric: 'count', jql: 'status = Done' })
  expect(grid.current.writeCell).toHaveBeenCalledWith(selected.current, '11', 'jql-result')
  expect(enqueue).toHaveBeenCalledWith([
    { rowIdx: 3, colIdx: 4, kind: 'jql', value: { jql: 'status = Done', metric: 'count' }, result: 11 },
  ])
})

test('automatic refresh writes counts/errors once for a loaded grid and ignores malformed addresses', async () => {
  const request = deferred<RefreshSheetResponse>()
  vi.mocked(refreshSheet).mockReturnValue(request.promise)
  const grid = gridHandle()
  const data = [['']]
  const cells = cellState(grid, vi.fn(), true)
  const hook = mountHook<ReturnType<typeof useSheetSync>, string[][] | null>(
    (input) => useSheetSync('s1', input, grid, cells), null,
  )
  expect(refreshSheet).not.toHaveBeenCalled()
  hook.rerender(data)
  expect(hook.current.isRefreshing).toBe(true)
  await act(async () => {
    request.resolve({ results: [
      { cell: 'A1', ok: true, count: 7 },
      { cell: 'Z200', ok: false, error: 'Bad JQL' },
      { cell: 'invalid', ok: true, count: 9 },
    ] })
  })
  expect(grid.current.writeCell.mock.calls).toEqual([
    [{ rowIdx: 0, colIdx: 0 }, '7', 'refresh'],
    [{ rowIdx: 199, colIdx: 25 }, '#ERROR: Bad JQL', 'refresh'],
  ])
  expect(hook.current.isRefreshing).toBe(false)
  hook.rerender(data)
  expect(refreshSheet).toHaveBeenCalledTimes(1)
})

test('manual refresh guards duplicate clicks, reports failure, and permits retry', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(refreshSheet).mockResolvedValueOnce({ results: [] })
  const grid = gridHandle()
  const cells = cellState(grid, vi.fn(), true)
  const hook = mountHook((data: string[][]) => useSheetSync('s1', data, grid, cells), [['']])
  await act(async () => {})
  const request = deferred<RefreshSheetResponse>()
  vi.mocked(refreshSheet).mockReturnValueOnce(request.promise).mockResolvedValueOnce({ results: [] })
  let operation!: Promise<void>
  act(() => { operation = hook.current.refresh(); void hook.current.refresh() })
  await act(async () => {})
  expect(refreshSheet).toHaveBeenCalledTimes(2)
  expect(hook.current.isRefreshing).toBe(true)
  await act(async () => { request.reject(new Error('Offline')); await operation })
  expect(hook.current.refreshMessage).toBe('Refresh failed. Please try again.')
  expect(hook.current.isRefreshing).toBe(false)
  await act(async () => { await hook.current.refresh() })
  expect(hook.current.refreshMessage).toBe('')
})

test('an obsolete automatic refresh cannot write into a newly loaded grid', async () => {
  const oldRequest = deferred<RefreshSheetResponse>()
  const newRequest = deferred<RefreshSheetResponse>()
  vi.mocked(refreshSheet).mockReturnValueOnce(oldRequest.promise).mockReturnValueOnce(newRequest.promise)
  const grid = gridHandle()
  const cells = cellState(grid, vi.fn(), true)
  const hook = mountHook((data: string[][]) => useSheetSync('s1', data, grid, cells), [['old']])
  await act(async () => {})
  hook.rerender([['new']])
  await act(async () => { oldRequest.resolve({ results: [{ cell: 'A1', ok: true, count: 1 }] }) })
  expect(grid.current.writeCell).not.toHaveBeenCalled()
  expect(hook.current.isRefreshing).toBe(true)
  await act(async () => { newRequest.resolve({ results: [{ cell: 'A1', ok: true, count: 2 }] }) })
  expect(grid.current.writeCell).toHaveBeenCalledWith({ rowIdx: 0, colIdx: 0 }, '2', 'refresh')
  expect(hook.current.isRefreshing).toBe(false)
})
