import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createWorkbookState } from '@/features/workbook/workbookState'
import { listSheets, createSheet, getSheet, importCsv, markSheetSeen, renameSheet, deleteSheet, deleteRows, insertColumns, insertRows } from '@/api/sheets'
import { saveCells } from '@/api/cells'
import { runQuery } from '@/api/queries'
import { refreshSheet } from '@/api/sync'
import { subscribeSheetEvents } from '@/api/realtime'
import { saveRowInputs } from '@/api/jiraSheets'
import type { GetSheetResponse, RunQueryResponse, SaveCellsResponse, SaveRowInputsResponse, SheetSummary, SprintCapacityRow } from '../../shared/api'

vi.mock('@/api/sheets', () => ({ listSheets: vi.fn(), createSheet: vi.fn(), getSheet: vi.fn(), importCsv: vi.fn(), markSheetSeen: vi.fn(), renameSheet: vi.fn(), deleteSheet: vi.fn(), deleteRows: vi.fn(), deleteColumns: vi.fn(), insertRows: vi.fn(), insertColumns: vi.fn() }))
vi.mock('@/api/cells', () => ({ saveCells: vi.fn() }))
vi.mock('@/api/queries', () => ({ runQuery: vi.fn() }))
vi.mock('@/api/sync', () => ({ refreshSheet: vi.fn() }))
vi.mock('@/api/realtime', () => ({ subscribeSheetEvents: vi.fn() }))
vi.mock('@/api/capacity', () => ({ listSprints: vi.fn() }))
vi.mock('@/api/jiraSheets', () => ({ saveRowInputs: vi.fn(), setFromJiraFilter: vi.fn(), addCustomColumn: vi.fn(), renameCustomColumn: vi.fn(), deleteCustomColumn: vi.fn() }))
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
  vi.mocked(markSheetSeen).mockResolvedValue({ ok: true })
  vi.mocked(subscribeSheetEvents).mockImplementation(async () => ({ unsubscribe: vi.fn(async () => {}), expiresAt: Date.now() / 1000 + 3600 }))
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

test('the first load keeps the visit times and marks the sheet seen once', async () => {
  const times = { lastSeenAt: '2026-11-10 09:00:00.000', jiraChangedAt: '2026-11-11 09:00:00.000', lastSyncedAt: '2026-11-11 09:00:00.000' }
  vi.mocked(getSheet).mockImplementation(async id => ({ sheet: sheets.find(sheet => sheet.id === id)!, cells: [], ...times }))
  const store = await open()
  expect(store.getSession('s1')?.visit).toEqual(times)
  expect(markSheetSeen).toHaveBeenCalledExactlyOnceWith('s1')
  // going back to a loaded tab reuses its session: no second mark
  store.select('s2')
  await tick()
  store.select('s1')
  await tick()
  expect(vi.mocked(markSheetSeen).mock.calls).toEqual([['s1'], ['s2']])
})

test('a finished refresh moves the sync times but keeps the last visit', async () => {
  const times = { lastSeenAt: '2026-11-10 09:00:00.000', jiraChangedAt: '2026-11-11 09:00:00.000', lastSyncedAt: '2026-11-11 09:00:00.000' }
  vi.mocked(getSheet).mockImplementation(async id => ({ sheet: sheets.find(sheet => sheet.id === id)!, cells: [], ...times }))
  const store = await open()
  vi.mocked(refreshSheet).mockResolvedValue({ results: [], lastSyncedAt: '2026-11-12 10:42:00.000', jiraChangedAt: '2026-11-12 10:40:00.000' })
  await store.getSession('s1')!.sync!.refresh()
  expect(store.getSession('s1')?.visit).toEqual({
    lastSeenAt: '2026-11-10 09:00:00.000', jiraChangedAt: '2026-11-12 10:40:00.000', lastSyncedAt: '2026-11-12 10:42:00.000',
  })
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
  const operation = first.query!.run({ rowIdx: 0, colIdx: 0 }, 'status = Done', 'count')
  store.select('s2')
  await tick()
  request.resolve({ metric: 'count', value: 9, approximate: true })
  await operation
  expect(first.load.state === 'ready' && first.load.grid[0][0]).toBe('9')
  expect(saveCells).toHaveBeenCalledWith('s1', [{ rowIdx: 0, colIdx: 0, kind: 'jql', value: { jql: 'status = Done', metric: 'count' }, result: 9 }])
  expect(store.getSession('s2')!.query!.getSnapshot().filterResult).toBeNull()
  const late = deferred<RunQueryResponse>()
  vi.mocked(runQuery).mockReturnValue(late.promise)
  const next = first.query!.run({ rowIdx: 0, colIdx: 0 }, 'status = Todo', 'count')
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
  const operation = store.getSession('s1')!.query!.run({ rowIdx: 0, colIdx: 0 }, 'status = Done', 'count')
  store.dispose()
  query.resolve({ metric: 'count', value: 5, approximate: true })
  await operation
  expect(saveCells).not.toHaveBeenCalled()
})

test('rename updates tab and session metadata without reloading or changing cells; conflict preserves name', async () => {
  const store = await open()
  const session = store.getSession('s1')!
  session.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'keep' }, display: 'keep' }])
  vi.mocked(renameSheet).mockResolvedValue({ sheet: { ...sheets[0], name: 'Planning' } })
  expect(await store.rename('s1', ' Planning ')).toBeNull()
  expect(renameSheet).toHaveBeenCalledExactlyOnceWith({ sheetId: 's1', name: 'Planning' })
  expect(store.getSnapshot().sheets[0].name).toBe('Planning')
  expect(session.load).toMatchObject({ sheet: { name: 'Planning' } })
  expect(session.cells!.snapshot({ rowIdx: 0, colIdx: 0 })?.display).toBe('keep')
  expect(getSheet).toHaveBeenCalledTimes(1)
  await store.rename('s1', ' ')
  await store.rename('s1', 'Planning')
  expect(renameSheet).toHaveBeenCalledTimes(1)
  vi.mocked(renameSheet).mockResolvedValue({ error: { code: 'NAME_CONFLICT', message: 'Duplicate name' } })
  expect(await store.rename('s1', 'Sheet 2')).toEqual({ kind: 'conflict', message: 'Duplicate name' })
  expect(store.getSnapshot().sheets[0].name).toBe('Planning')
})

test('lost rename responses reconcile before retry and keep retained sessions', async () => {
  const store = await open()
  const session = store.getSession('s1')
  vi.mocked(renameSheet).mockRejectedValue(new Error('lost response'))
  vi.mocked(listSheets).mockResolvedValue({ sheets: [{ ...sheets[0], name: 'Saved remotely' }, sheets[1]] })
  expect(await store.rename('s1', 'Saved remotely')).toBeNull()
  expect(store.getSession('s1')).toBe(session)
  vi.mocked(listSheets).mockRejectedValue(new Error('offline'))
  expect(await store.rename('s1', 'Another name')).toMatchObject({ kind: 'error' })
  await store.rename('s1', 'Another name')
  expect(renameSheet).toHaveBeenCalledTimes(2)
})

test('delete waits for pending saves and ignores duplicate submission', async () => {
  const store = await open()
  const request = deferred<SaveCellsResponse>()
  vi.mocked(saveCells).mockReturnValueOnce(request.promise)
  store.getSession('s1')!.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'draft' }, display: 'draft' }])
  vi.mocked(deleteSheet).mockResolvedValue({ deletedSheetId: 's1' })
  const operation = store.delete('s1')
  expect(await store.delete('s1')).toBe(false)
  expect(deleteSheet).not.toHaveBeenCalled()
  request.resolve({ results: [{ rowIdx: 0, colIdx: 0, ok: true }] })
  expect(await operation).toBe(true)
  expect(deleteSheet).toHaveBeenCalledExactlyOnceWith('s1')
  expect(store.getSnapshot()).toMatchObject({ activeId: 's2', sheets: [sheets[1]] })
  expect(store.getSession('s1')).toBeNull()
})

test('failed saves prevent delete and retain editable values and retry controls', async () => {
  const store = await open()
  vi.mocked(saveCells).mockRejectedValueOnce(new Error('offline'))
  const session = store.getSession('s1')!
  session.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'draft' }, display: 'draft' }])
  await tick()
  expect(await store.delete('s1')).toBe(false)
  expect(deleteSheet).not.toHaveBeenCalled()
  expect(store.getSnapshot().deletionErrors).toEqual({})
  session.queue!.retry()
  await tick()
  expect(session.saveStatus.unsaved).toBe(false)
  session.cells!.apply([{ input: { rowIdx: 0, colIdx: 1, kind: 'manual', value: 'editable' }, display: 'editable' }])
  expect(session.cells!.snapshot({ rowIdx: 0, colIdx: 1 })?.display).toBe('editable')
})

test('partial delete keeps read-only cached data and retry cleans up without resaving', async () => {
  const store = await open()
  const session = store.getSession('s1')!
  session.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'keep cache' }, display: 'keep cache' }])
  await tick()
  vi.mocked(deleteSheet).mockResolvedValueOnce({ error: { code: 'DELETE_INCOMPLETE', message: 'Retry cleanup' } })
  expect(await store.delete('s1')).toBe(false)
  expect(store.getSnapshot().deletionErrors.s1).toBe('Retry cleanup')
  session.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'blocked' }, display: 'blocked' }])
  expect(session.cells!.snapshot({ rowIdx: 0, colIdx: 0 })?.display).toBe('keep cache')
  vi.mocked(deleteSheet).mockResolvedValueOnce({ deletedSheetId: 's1' })
  expect(await store.delete('s1')).toBe(true)
  expect(saveCells).toHaveBeenCalledTimes(1)
  expect(store.getSnapshot().deletionErrors).toEqual({})
})

test('lost delete response is reconciled; failed reconciliation keeps tab blocked', async () => {
  const store = await open()
  vi.mocked(deleteSheet).mockRejectedValue(new Error('response lost'))
  vi.mocked(listSheets).mockRejectedValueOnce(new Error('offline'))
  expect(await store.delete('s1')).toBe(false)
  expect(store.getSnapshot().sheets).toHaveLength(2)
  expect(store.getSnapshot().deletionErrors.s1).toBeTruthy()
  vi.mocked(listSheets).mockResolvedValue({ sheets: [sheets[1]] })
  expect(await store.delete('s1')).toBe(true)
  expect(deleteSheet).toHaveBeenCalledTimes(1)
})

test('inactive and final deletion preserve selection and restore empty chooser', async () => {
  const store = await open()
  vi.mocked(deleteSheet).mockImplementation(async id => ({ deletedSheetId: id }))
  expect(await store.delete('s2')).toBe(true)
  expect(store.getSnapshot().activeId).toBe('s1')
  expect(await store.delete('s1')).toBe(true)
  expect(store.getSnapshot()).toMatchObject({ activeId: null, sheets: [], isChoosing: true })
})

test('deleting rightmost active sheet selects its left neighbour', async () => {
  const store = await open()
  store.select('s2')
  await tick()
  vi.mocked(deleteSheet).mockResolvedValue({ deletedSheetId: 's2' })
  await store.delete('s2')
  expect(store.getSnapshot().activeId).toBe('s1')
})

test('deleted sessions ignore late loads, queries and refreshes', async () => {
  const store = await open()
  const session = store.getSession('s1')!
  const query = deferred<RunQueryResponse>()
  const refresh = deferred<Awaited<ReturnType<typeof refreshSheet>>>()
  vi.mocked(runQuery).mockReturnValue(query.promise)
  vi.mocked(refreshSheet).mockReturnValue(refresh.promise)
  const querying = session.query!.run({ rowIdx: 0, colIdx: 0 }, 'status = Done', 'count')
  const refreshing = session.sync!.refresh()
  await tick()
  const load = deferred<GetSheetResponse>()
  vi.mocked(getSheet).mockReturnValueOnce(load.promise)
  store.select('s2')
  vi.mocked(deleteSheet).mockImplementation(async id => ({ deletedSheetId: id }))
  await store.delete('s1')
  await store.delete('s2')
  query.resolve({ metric: 'count', value: 9, approximate: true })
  refresh.resolve({ results: [{ cell: 'A1', ok: true, count: 8 }] })
  load.resolve({ sheet: sheets[1], cells: [] })
  await Promise.all([querying, refreshing])
  await tick()
  expect(saveCells).not.toHaveBeenCalled()
  expect(store.getSessions()).toEqual([])
  expect(store.getSnapshot().sheets).toEqual([])
})

const manual = (value: string): GetSheetResponse => ({
  sheet: sheets[0],
  cells: [{ sheetId: 's1', rowIdx: 0, colIdx: 0, kind: 'manual', value, isBold: false, isItalic: false, fontSize: null,
    fontColor: null, isStrikethrough: false, fillColor: null, hAlign: null, fontFamily: null, borders: null,
    updatedBy: null, updatedAt: '' }],
})
const events = () => vi.mocked(subscribeSheetEvents).mock.calls[0]

test('deleting rows waits for pending saves, then shows the moved cells and their formatting', async () => {
  const store = await open()
  const session = store.getSession('s1')!
  const save = deferred<SaveCellsResponse>()
  vi.mocked(saveCells).mockReturnValueOnce(save.promise)
  session.cells!.apply([{ input: { rowIdx: 1, colIdx: 0, kind: 'manual', value: 'moves up' }, display: 'moves up' }])
  const saved = manual('moves up')
  vi.mocked(deleteRows).mockResolvedValue(saved)

  const operation = store.changeLines('s1', 'delete', 'row', 0, 1)
  await tick()
  expect(session.changingLines).toBe(true)
  expect(deleteRows).not.toHaveBeenCalled()
  save.resolve({ results: [{ rowIdx: 1, colIdx: 0, ok: true }] })
  await operation

  expect(deleteRows).toHaveBeenCalledExactlyOnceWith('s1', 0, 1)
  expect(session.cells!.snapshot({ rowIdx: 0, colIdx: 0 })?.display).toBe('moves up')
  expect(session.cells!.snapshot({ rowIdx: 1, colIdx: 0 })?.display).toBe('')
  expect(session.load).toMatchObject({ state: 'ready', cells: saved.cells })
  expect(session).toMatchObject({ changingLines: false, lineError: '' })
})

test('inserting rows drops a running query, so its answer cannot land on the moved row', async () => {
  const store = await open()
  const session = store.getSession('s1')!
  const query = deferred<RunQueryResponse>()
  vi.mocked(runQuery).mockReturnValue(query.promise)
  const querying = session.query!.run({ rowIdx: 0, colIdx: 0 }, 'status = Done', 'count')
  await tick()
  vi.mocked(insertRows).mockResolvedValue(manual('moved down'))

  await store.changeLines('s1', 'insert', 'row', 0, 1)
  query.resolve({ metric: 'count', value: 9, approximate: true })
  await querying
  await tick()

  expect(session.cells!.snapshot({ rowIdx: 0, colIdx: 0 })?.display).toBe('moved down')
  expect(saveCells).not.toHaveBeenCalled()
})

test('a rejected cell stops an insert with a message instead of a reload', async () => {
  const store = await open()
  const session = store.getSession('s1')!
  vi.mocked(saveCells).mockResolvedValueOnce({ results: [{ rowIdx: 0, colIdx: 0, ok: false, error: 'Cell value is too long.' }] })
  session.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'too long' }, display: 'too long' }])
  await tick()

  await store.changeLines('s1', 'insert', 'row', 0, 1)

  expect(insertRows).not.toHaveBeenCalled()
  expect(session).toMatchObject({ changingLines: false, lineError: 'Save or fix your changes before you insert rows.' })
})

test('a failed row delete shows a message and reloads the sheet', async () => {
  const store = await open()
  const session = store.getSession('s1')!
  vi.mocked(deleteRows).mockRejectedValue(new Error('Choose rows inside the grid.'))
  vi.mocked(getSheet).mockResolvedValueOnce(manual('reloaded'))

  await store.changeLines('s1', 'delete', 'row', 0, 1)
  await tick()

  expect(session).toMatchObject({ changingLines: false, lineError: "Couldn't delete the rows. The sheet was reloaded." })
  expect(getSheet).toHaveBeenCalledTimes(2)
  expect(session.cells!.snapshot({ rowIdx: 0, colIdx: 0 })?.display).toBe('reloaded')
})

test('a live event refetches that loaded sheet and shows the other viewer\'s cell', async () => {
  const store = await open()
  expect(subscribeSheetEvents).toHaveBeenCalledOnce()
  vi.mocked(getSheet).mockResolvedValueOnce(manual('theirs'))
  events()[0]({ type: 'cell_changed', sheetId: 's1' })
  await tick()
  expect(getSheet).toHaveBeenCalledTimes(2)
  expect(store.getSession('s1')?.cells?.snapshot({ rowIdx: 0, colIdx: 0 })?.display).toBe('theirs')
  expect(saveCells).not.toHaveBeenCalled()
})

test('events for sheets that are not loaded are ignored', async () => {
  await open()
  events()[0]({ type: 'jira_changed', sheetId: 's2' })
  events()[0]({ type: 'cell_changed', sheetId: 'other' })
  await tick()
  expect(getSheet).toHaveBeenCalledExactlyOnceWith('s1')
})

test('events during a refetch run it once more, not once each', async () => {
  await open()
  const first = deferred<GetSheetResponse>()
  vi.mocked(getSheet).mockReturnValueOnce(first.promise)
  for (let i = 0; i < 3; i++) events()[0]({ type: 'cell_changed', sheetId: 's1' })
  await tick()
  first.resolve(manual('a'))
  await tick()
  // the load, the first run, and one rerun for the events that came in during it
  expect(getSheet).toHaveBeenCalledTimes(3)
})

test('a lost subscription resubscribes and catches up loaded sheets; closing unsubscribes', async () => {
  const store = await open()
  const first = await vi.mocked(subscribeSheetEvents).mock.results[0].value
  vi.mocked(getSheet).mockResolvedValueOnce(manual('missed'))
  events()[1]()
  await tick()
  expect(first.unsubscribe).toHaveBeenCalledOnce()
  expect(subscribeSheetEvents).toHaveBeenCalledTimes(2)
  expect(store.getSession('s1')?.cells?.snapshot({ rowIdx: 0, colIdx: 0 })?.display).toBe('missed')

  const second = await vi.mocked(subscribeSheetEvents).mock.results[1].value
  store.dispose()
  expect(second.unsubscribe).toHaveBeenCalledOnce()
})

test('another user\'s new tab is added in order without switching to it', async () => {
  const store = await open()
  const theirs: SheetSummary = { id: 's3', name: 'Sheet 3', type: 'blank', order: 2 }
  vi.mocked(listSheets).mockResolvedValueOnce({ sheets: [...sheets, theirs] })

  events()[0]({ type: 'tabs_changed', sheetId: 's3' })
  await tick()

  expect(store.getSnapshot()).toMatchObject({ sheets: [...sheets, theirs], activeId: 's1' })
  expect(getSheet).toHaveBeenCalledExactlyOnceWith('s1')
})

test('another user\'s rename shows in the tab and the open session', async () => {
  const store = await open()
  const renamed = { ...sheets[0], name: 'Plan' }
  vi.mocked(listSheets).mockResolvedValueOnce({ sheets: [renamed, sheets[1]] })

  events()[0]({ type: 'tabs_changed', sheetId: 's1' })
  await tick()

  expect(store.getSnapshot().sheets[0].name).toBe('Plan')
  expect(store.getSession('s1')?.load).toMatchObject({ state: 'ready', sheet: renamed })
})

test('another user deleting the open tab opens its right neighbour and drops its session', async () => {
  const store = await open()
  vi.mocked(listSheets).mockResolvedValueOnce({ sheets: [sheets[1]] })

  events()[0]({ type: 'tabs_changed', sheetId: 's1' })
  await tick()

  expect(store.getSnapshot()).toMatchObject({ sheets: [sheets[1]], activeId: 's2' })
  expect(store.getSession('s1')).toBeNull()
  expect(store.getSession('s2')?.load.state).toBe('ready')
})

test('a tab event during our own rename waits, then syncs once it finishes', async () => {
  const store = await open()
  const rename = deferred<{ sheet: SheetSummary }>()
  vi.mocked(renameSheet).mockReturnValueOnce(rename.promise)
  const renaming = store.rename('s1', 'Mine')
  await tick()
  const theirs: SheetSummary = { id: 's3', name: 'Sheet 3', type: 'blank', order: 2 }
  const mine = { ...sheets[0], name: 'Mine' }
  vi.mocked(listSheets).mockResolvedValueOnce({ sheets: [mine, sheets[1], theirs] })

  events()[0]({ type: 'tabs_changed', sheetId: 's3' })
  await tick()
  // only the startup list so far
  expect(listSheets).toHaveBeenCalledOnce()

  rename.resolve({ sheet: mine })
  await renaming
  await tick()
  expect(listSheets).toHaveBeenCalledTimes(2)
  expect(store.getSnapshot().sheets).toEqual([mine, sheets[1], theirs])
})

test('a failed tab reload keeps the tabs as they were', async () => {
  const store = await open()
  vi.mocked(listSheets).mockRejectedValueOnce(new Error('offline'))

  events()[0]({ type: 'tabs_changed', sheetId: 's2' })
  await tick()

  expect(store.getSnapshot()).toMatchObject({ state: 'ready', sheets, activeId: 's1' })
})

test('From Jira: creating opens a table session, and live events reload its rows', async () => {
  const jiraSheet: SheetSummary = { id: 'j1', name: 'Sheet 3', type: 'from_jira', order: 2 }
  const rows = (keys: string[]) => keys.map(id => ({ rowKey: `issue:${id}`, inputs: {},
    jiraValues: { issueId: id, key: `MSD-${id}`, summary: '', status: 'To Do', assignee: null, issueType: 'Task', priority: null } }))
  const response = (keys: string[]): GetSheetResponse => ({ sheet: jiraSheet, cells: [],
    config: { jql: '', editorMode: 'basic', customColumns: [] }, rows: rows(keys) })
  vi.mocked(createSheet).mockResolvedValue({ sheet: jiraSheet })
  vi.mocked(getSheet).mockImplementation(async id => id === 'j1' ? response(['1'])
    : { sheet: sheets.find(sheet => sheet.id === id)!, cells: [] })
  const store = await open()
  store.openChooser()
  await store.createFromJira()
  await tick()
  expect(createSheet).toHaveBeenCalledExactlyOnceWith({ type: 'from_jira' })
  const session = store.getSession('j1')
  expect(store.getSnapshot()).toMatchObject({ activeId: 'j1', isChoosing: false })
  expect(session).toMatchObject({ load: { state: 'ready' }, cells: null, query: null, sync: null })
  expect(session?.table?.getSnapshot().rows).toHaveLength(1)

  vi.mocked(getSheet).mockResolvedValueOnce(response(['1', '2']))
  events()[0]({ type: 'jira_changed', sheetId: 'j1' })
  await tick()
  expect(session?.table?.getSnapshot().rows.map(row => row.rowKey)).toEqual(['issue:1', 'issue:2'])
})

test('a CSV import opens the new sheet', async () => {
  const imported: SheetSummary = { id: 's3', name: 'Sheet 3', type: 'import_csv', order: 2 }
  vi.mocked(importCsv).mockResolvedValue({ sheet: imported, importedCells: 1 })
  const store = await open()
  store.openChooser()
  await store.importCsvFile(new File(['a'], 'data.csv'))
  await tick()
  expect(importCsv).toHaveBeenCalledExactlyOnceWith({ fileName: 'data.csv', cells: [{ rowIdx: 0, colIdx: 0, kind: 'manual', value: 'a' }] })
  expect(store.getSnapshot()).toMatchObject({ activeId: 's3', isChoosing: false, createError: '' })
})

test('a failed CSV import shows the backend message', async () => {
  vi.mocked(importCsv).mockResolvedValue({ error: { code: 'IMPORT_FAILED', message: 'Import failed.' } })
  const store = await open()
  store.openChooser()
  await store.importCsvFile(new File(['a'], 'data.csv'))
  expect(store.getSnapshot()).toMatchObject({ activeId: 's1', isChoosing: true, createError: 'Import failed.', needsReconcile: false })
})

test('inserting a column waits for pending saves, then shows the cells moved right', async () => {
  const store = await open()
  const session = store.getSession('s1')!
  const save = deferred<SaveCellsResponse>()
  vi.mocked(saveCells).mockReturnValueOnce(save.promise)
  session.cells!.apply([{ input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'moves right' }, display: 'moves right' }])
  const saved = manual('moves right')
  saved.cells[0] = { ...saved.cells[0], colIdx: 1 }
  vi.mocked(insertColumns).mockResolvedValue(saved)

  const operation = store.changeLines('s1', 'insert', 'col', 0, 1)
  await tick()
  expect(insertColumns).not.toHaveBeenCalled()
  save.resolve({ results: [{ rowIdx: 0, colIdx: 0, ok: true }] })
  await operation

  expect(insertColumns).toHaveBeenCalledExactlyOnceWith('s1', 0, 1)
  expect(session.cells!.snapshot({ rowIdx: 0, colIdx: 0 })?.display).toBe('')
  expect(session.cells!.snapshot({ rowIdx: 0, colIdx: 1 })?.display).toBe('moves right')
  expect(session).toMatchObject({ changingLines: false, lineError: '' })
})

test('every sheet opens on A1 and keeps its own last cell across tab switches', async () => {
  const store = await open()
  expect(store.getSession('s1')!.selection).toEqual({ rowIdx: 0, colIdx: 0 })

  store.selectCell('s1', { rowIdx: 4, colIdx: 2 })
  store.select('s2')
  await tick()
  expect(store.getSession('s2')!.selection).toEqual({ rowIdx: 0, colIdx: 0 })

  store.select('s1')
  await tick()
  expect(store.getSession('s1')!.selection).toEqual({ rowIdx: 4, colIdx: 2 })
})

// ---- Sprint Capacity live sync ----

const capacitySheet: SheetSummary = { id: 'c1', name: 'Sheet 4', type: 'sprint_capacity', order: 0 }

/** A capacity row for one assignee with their allocated hours and Available Hours. */
const capacityRow = (name: string, allocatedHours: number, available: number | null = null): SprintCapacityRow => ({
  rowKey: `user:${name}`,
  jiraValues: { name, allocatedHours, hasMissingEstimates: false },
  inputs: available === null ? {} : { available_hours: available },
})

/** The getSheet response for the capacity sheet. */
const capacityResponse = (rows: SprintCapacityRow[], lastSyncedAt: string | null = null): GetSheetResponse => ({
  sheet: capacitySheet, cells: [], config: { sprintId: 7, customColumns: [] }, rows, lastSyncedAt,
})

/** Opens a workbook whose only sheet is the capacity sheet. */
async function openCapacity(rows: SprintCapacityRow[]) {
  vi.mocked(listSheets).mockResolvedValue({ sheets: [capacitySheet] })
  vi.mocked(getSheet).mockResolvedValue(capacityResponse(rows))
  const store = await open()
  return { store, capacity: store.getSession('c1')!.capacity! }
}

test('Sprint Capacity: a Jira change event shows the new rows and moves the sync time', async () => {
  const { store, capacity } = await openCapacity([capacityRow('alex', 5), capacityRow('cassie', 8, 30)])

  // cassie was unassigned, sam picked up work, alex's estimate went up
  vi.mocked(getSheet).mockResolvedValueOnce(capacityResponse([capacityRow('alex', 9), capacityRow('sam', 3)], '2026-11-15T01:00:00Z'))
  events()[0]({ type: 'jira_changed', sheetId: 'c1' })
  await tick()

  const rows = capacity.getSnapshot().rows
  expect(rows.map(row => [row.jiraValues.name, row.jiraValues.allocatedHours])).toEqual([['alex', 9], ['sam', 3]])
  expect(store.getSession('c1')?.visit?.lastSyncedAt).toBe('2026-11-15T01:00:00Z')
  expect(saveRowInputs).not.toHaveBeenCalled()
})

test('Sprint Capacity: an event waits for a pending Available Hours save, then keeps the value', async () => {
  const { capacity } = await openCapacity([capacityRow('alex', 5)])
  const save = deferred<SaveRowInputsResponse>()
  vi.mocked(saveRowInputs).mockReturnValueOnce(save.promise)
  capacity.setInputs([{ rowKey: 'user:alex', columnKey: 'available_hours', value: 40 }])

  events()[0]({ type: 'cell_changed', sheetId: 'c1' })
  await tick()
  expect(getSheet).toHaveBeenCalledTimes(1) // only the first load

  vi.mocked(getSheet).mockResolvedValueOnce(capacityResponse([capacityRow('alex', 5, 40)]))
  save.resolve({ saved: 1 })
  await tick()

  expect(getSheet).toHaveBeenCalledTimes(2)
  expect(capacity.getSnapshot().rows[0].inputs.available_hours).toBe(40)
})

test('Sprint Capacity: a refetch that finishes after the workbook closed changes nothing', async () => {
  const { store, capacity } = await openCapacity([capacityRow('alex', 5)])
  const refetch = deferred<GetSheetResponse>()
  vi.mocked(getSheet).mockReturnValueOnce(refetch.promise)

  events()[0]({ type: 'jira_changed', sheetId: 'c1' })
  await tick()
  store.dispose()
  refetch.resolve(capacityResponse([capacityRow('sam', 3)]))
  await tick()

  expect(capacity.getSnapshot().rows.map(row => row.jiraValues.name)).toEqual(['alex'])
})

test('Sprint Capacity: creating sends the sprint name the picker showed', async () => {
  vi.mocked(createSheet).mockResolvedValue({ sheet: capacitySheet })
  const store = await open()
  vi.mocked(getSheet).mockResolvedValue(capacityResponse([]))
  store.openChooser()
  await store.createSprint(7, 'Sprint 2')
  expect(createSheet).toHaveBeenCalledExactlyOnceWith({ type: 'sprint_capacity', config: { sprintId: 7, sprintName: 'Sprint 2' } })
})

test('a delete answered "not found" removes the tab only when the list agrees', async () => {
  const store = await open()
  vi.mocked(deleteSheet).mockResolvedValue({ error: { code: 'NOT_FOUND', message: 'Gone' } })
  vi.mocked(listSheets).mockResolvedValue({ sheets })
  expect(await store.delete('s1')).toBe(false)
  expect(store.getSnapshot().sheets).toHaveLength(2)
  expect(store.getSnapshot().deletionErrors.s1).toBe('Gone')
  vi.mocked(listSheets).mockResolvedValue({ sheets: [sheets[1]] })
  expect(await store.delete('s1')).toBe(true)
  expect(store.getSnapshot()).toMatchObject({ sheets: [sheets[1]], activeId: 's2' })
  expect(store.getSnapshot().deletionErrors.s1).toBeUndefined()
})

test('a delete answered after the workbook closed changes nothing', async () => {
  const store = await open()
  const request = deferred<{ deletedSheetId: string }>()
  vi.mocked(deleteSheet).mockReturnValue(request.promise)
  const operation = store.delete('s1')
  await tick()
  store.dispose()
  const before = store.getSnapshot()
  request.resolve({ deletedSheetId: 's1' })
  expect(await operation).toBe(false)
  expect(store.getSnapshot()).toBe(before)
})

test('a lost delete whose reconcile finishes after the workbook closed changes nothing', async () => {
  const store = await open()
  const list = deferred<{ sheets: SheetSummary[] }>()
  vi.mocked(deleteSheet).mockRejectedValue(new Error('response lost'))
  vi.mocked(listSheets).mockReturnValue(list.promise)
  const operation = store.delete('s1')
  await tick()
  store.dispose()
  const before = store.getSnapshot()
  list.resolve({ sheets: [sheets[1]] })
  expect(await operation).toBe(false)
  expect(store.getSnapshot()).toBe(before)
})

test('a lost rename whose sheet is gone from the reloaded list asks to retry and does not block the retry', async () => {
  const store = await open()
  vi.mocked(renameSheet).mockRejectedValue(new Error('lost response'))
  vi.mocked(listSheets).mockResolvedValue({ sheets: [sheets[1]] })
  expect(await store.rename('s1', 'New name')).toMatchObject({ kind: 'error' })
  // the list answered, so the rename is no longer uncertain and is sent again
  expect(await store.rename('s1', 'New name')).toMatchObject({ kind: 'error' })
  expect(renameSheet).toHaveBeenCalledTimes(2)
})

test('a rename reconcile that finishes after the workbook closed changes nothing', async () => {
  const store = await open()
  const list = deferred<{ sheets: SheetSummary[] }>()
  vi.mocked(renameSheet).mockRejectedValue(new Error('lost response'))
  vi.mocked(listSheets).mockReturnValue(list.promise)
  const operation = store.rename('s1', 'Saved remotely')
  await tick()
  store.dispose()
  const before = store.getSnapshot()
  list.resolve({ sheets: [{ ...sheets[0], name: 'Saved remotely' }, sheets[1]] })
  expect(await operation).toBeNull()
  expect(store.getSnapshot()).toBe(before)
})

test('a refetch that finishes after the workbook closed changes nothing', async () => {
  const store = await open()
  const first = deferred<GetSheetResponse>()
  vi.mocked(getSheet).mockReturnValueOnce(first.promise)
  events()[0]({ type: 'cell_changed', sheetId: 's1' })
  await tick()
  store.dispose()
  first.resolve(manual('late'))
  await tick()
  // no rerun after dispose
  expect(getSheet).toHaveBeenCalledTimes(2)
})
