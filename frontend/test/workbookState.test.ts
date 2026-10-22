import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createWorkbookState } from '@/features/workbook/workbookState'
import { listSheets, createSheet, getSheet } from '@/api/sheets'
import { saveCells } from '@/api/cells'
import { runQuery } from '@/api/queries'
import { refreshSheet } from '@/api/sync'
import type { GetSheetResponse, RunQueryResponse, SaveCellsResponse, SheetSummary } from '../../shared/api'

vi.mock('@/api/sheets', () => ({ listSheets: vi.fn(), createSheet: vi.fn(), getSheet: vi.fn() }))
vi.mock('@/api/cells', () => ({ saveCells: vi.fn() }))
vi.mock('@/api/queries', () => ({ runQuery: vi.fn() }))
vi.mock('@/api/sync', () => ({ refreshSheet: vi.fn() }))
const sheets: SheetSummary[] = [1, 2].map(n => ({ id: `s${n}`, name: `Sheet ${n}`, type: 'blank', order: n - 1 }))
const stores: ReturnType<typeof createWorkbookState>[] = []
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
async function open() {
  const store = createWorkbookState()
  stores.push(store)
  store.start()
  await tick()
  return store
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listSheets).mockResolvedValue({ sheets })
  vi.mocked(getSheet).mockImplementation(async id => ({ sheet: sheets.find(sheet => sheet.id === id)!, cells: [] }))
  vi.mocked(saveCells).mockImplementation(async (_id, cells) => ({ results: cells.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true })) }))
  vi.mocked(refreshSheet).mockResolvedValue({ results: [] })
})
afterEach(() => { stores.splice(0).forEach(store => store.dispose()) })

test('startup failures are not empty workspaces; retry loads the first saved sheet without creating', async () => {
  vi.mocked(listSheets).mockRejectedValueOnce(new Error('offline'))
  const store = await open()
  expect(store.getSnapshot()).toMatchObject({ state: 'error', isChoosing: false })
  expect(getSheet).not.toHaveBeenCalled()
  await store.retryList()
  await tick()
  expect(store.getSnapshot()).toMatchObject({ state: 'ready', activeId: 's1', isChoosing: false })
  expect(getSheet).toHaveBeenCalledExactlyOnceWith('s1')
  expect(createSheet).not.toHaveBeenCalled()
})

test('empty startup and creation guard: one mutation, no navigation, retained tab after load failure', async () => {
  vi.mocked(listSheets).mockResolvedValue({ sheets: [] })
  const request = deferred<{ sheet: SheetSummary }>()
  vi.mocked(createSheet).mockReturnValue(request.promise)
  const store = await open()
  expect(store.getSnapshot()).toMatchObject({ activeId: null, isChoosing: true })
  const operation = store.createBlank()
  void store.createBlank()
  store.closeChooser()
  store.select('s1')
  expect(createSheet).toHaveBeenCalledTimes(1)
  expect(store.getSnapshot().creating).toBe(true)
  vi.mocked(getSheet).mockRejectedValueOnce(new Error('load failed'))
  request.resolve({ sheet: sheets[0] })
  await operation
  await tick()
  expect(store.getSnapshot()).toMatchObject({ sheets: [sheets[0]], activeId: 's1', isChoosing: false })
  expect(store.getSession('s1')?.load).toMatchObject({ state: 'error' })
  store.retryLoad('s1')
  await tick()
  expect(store.getSession('s1')?.load.state).toBe('ready')
  expect(createSheet).toHaveBeenCalledTimes(1)
})

test('uncertain creation reconciles without retrying the mutation; failed reconciliation blocks another create', async () => {
  const store = await open()
  store.openChooser()
  vi.mocked(createSheet).mockRejectedValue(new Error('response lost'))
  vi.mocked(listSheets).mockRejectedValueOnce(new Error('offline'))
  await store.createBlank()
  expect(store.getSnapshot()).toMatchObject({ needsReconcile: true, activeId: 's1', sheets, isChoosing: true })
  await store.createBlank()
  expect(createSheet).toHaveBeenCalledTimes(1)
  const created: SheetSummary = { id: 's3', name: 'Sheet 3', type: 'blank', order: 2 }
  vi.mocked(listSheets).mockResolvedValue({ sheets: [...sheets, created] })
  await store.reconcile()
  expect(store.getSnapshot()).toMatchObject({ needsReconcile: false, activeId: 's1', sheets: [...sheets, created] })
  expect(createSheet).toHaveBeenCalledTimes(1)
})

test('slow worksheet loads never change the latest selected tab', async () => {
  const first = deferred<GetSheetResponse>()
  vi.mocked(getSheet).mockImplementationOnce(() => first.promise)
  const store = await open()
  store.select('s2')
  await tick()
  first.resolve({ sheet: sheets[0], cells: [] })
  await tick()
  expect(store.getSnapshot().activeId).toBe('s2')
  expect(store.getSession('s1')?.load.state).toBe('ready')
})

test('independent values, failed inactive saves and retries survive switching without reloading', async () => {
  const request = deferred<SaveCellsResponse>()
  vi.mocked(saveCells).mockImplementationOnce(() => request.promise)
  const store = await open()
  const first = store.getSession('s1')!
  first.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'first' }, display: 'first' }])
  store.select('s2')
  await tick()
  const second = store.getSession('s2')!
  second.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'second' }, display: 'second' }])
  request.reject(new Error('offline'))
  await tick()
  expect(first.saveStatus).toMatchObject({ unsaved: true, error: 'offline' })
  expect(second.saveStatus.error).toBeNull()
  first.queue!.retry()
  await tick()
  expect(saveCells).toHaveBeenLastCalledWith('s1', [{ rowIdx: 0, colIdx: 0, kind: 'manual', value: 'first' }])
  store.select('s1')
  expect(first.load.state === 'ready' && first.load.grid[0][0]).toBe('first')
  expect(second.load.state === 'ready' && second.load.grid[0][0]).toBe('second')
  expect(getSheet).toHaveBeenCalledTimes(2)
})

test('late queries save to their detached originating worksheet and respect newer edits', async () => {
  const request = deferred<RunQueryResponse>()
  vi.mocked(runQuery).mockReturnValue(request.promise)
  const store = await open()
  const first = store.getSession('s1')!
  const operation = first.query!.run({ rowIdx: 0, colIdx: 0 }, 'status = Done')
  store.select('s2')
  await tick()
  request.resolve({ metric: 'count', value: 9, approximate: true })
  await operation
  expect(first.load.state === 'ready' && first.load.grid[0][0]).toBe('9')
  expect(saveCells).toHaveBeenCalledWith('s1', [{ rowIdx: 0, colIdx: 0, kind: 'jql', value: { jql: 'status = Done', metric: 'count' } }])
  expect(store.getSession('s2')!.query!.getSnapshot().filterResult).toBeNull()
  const late = deferred<RunQueryResponse>()
  vi.mocked(runQuery).mockReturnValue(late.promise)
  const next = first.query!.run({ rowIdx: 0, colIdx: 0 }, 'status = Todo')
  first.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'newer' }, display: 'newer' }])
  late.resolve({ metric: 'count', value: 17, approximate: true })
  await next
  expect(first.load.state === 'ready' && first.load.grid[0][0]).toBe('newer')
})

test('refresh waits for original saves, runs for that sheet and cannot overwrite a newer manual edit', async () => {
  const store = await open()
  const first = store.getSession('s1')!
  const save = deferred<SaveCellsResponse>()
  vi.mocked(saveCells).mockReturnValueOnce(save.promise)
  first.cells!.apply([0, 1].map(colIdx => ({
    input: { rowIdx: 0, colIdx, kind: 'jql', value: { jql: '', metric: 'count' } }, display: '1',
  })))
  const response = deferred<Awaited<ReturnType<typeof refreshSheet>>>()
  vi.mocked(refreshSheet).mockReturnValue(response.promise)
  const operation = first.sync!.refresh()
  store.select('s2')
  await tick()
  expect(refreshSheet).not.toHaveBeenCalled()
  save.resolve({ results: [0, 1].map(colIdx => ({ rowIdx: 0, colIdx, ok: true })) })
  await tick()
  expect(refreshSheet).toHaveBeenCalledExactlyOnceWith('s1')
  first.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'keep' }, display: 'keep' }])
  response.resolve({ results: [{ cell: 'A1', ok: true, count: 99 }, { cell: 'B1', ok: true, count: 23 }] })
  await operation
  expect(first.load.state === 'ready' && first.load.grid[0][0]).toBe('keep')
  expect(first.load.state === 'ready' && first.load.grid[0][1]).toBe('23')
  expect(store.getSession('s2')!.sync!.getSnapshot()).toEqual({ isRefreshing: false, refreshMessage: '' })
  store.select('s1')
  expect(store.getSession('s1')).toBe(first)
})

test('unmount invalidates pending loads and query writes; StrictMode restart can load again', async () => {
  const response = deferred<GetSheetResponse>()
  vi.mocked(getSheet).mockImplementationOnce(() => response.promise)
  const store = await open()
  store.dispose()
  store.start()
  await tick()
  response.resolve({ sheet: sheets[0], cells: [] })
  await tick()
  expect(store.getSession('s1')!.load.state).toBe('ready')
  const query = deferred<RunQueryResponse>()
  vi.mocked(runQuery).mockReturnValue(query.promise)
  const operation = store.getSession('s1')!.query!.run({ rowIdx: 0, colIdx: 0 }, 'status = Done')
  store.dispose()
  query.resolve({ metric: 'count', value: 5, approximate: true })
  await operation
  expect(saveCells).not.toHaveBeenCalled()
})
