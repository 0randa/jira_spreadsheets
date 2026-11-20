import { expect, test, vi } from 'vitest'
import { cellsToSnapshots, createCellState } from '@/features/grid/cellState'
import { createSaveQueue } from '@/features/grid/saveQueue'
import type { CellInput, SaveCellsResponse } from '@/features/grid/types'

const position = { rowIdx: 0, colIdx: 0 }
const query = { jql: '', metric: 'count' as const }
const ok = (inputs: CellInput[]): SaveCellsResponse => ({ results: inputs.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true })) })
function setup(save = async (inputs: CellInput[]) => ok(inputs)) {
  const queue = createSaveQueue(save)
  const state = createCellState([['7']], new Map([['0:0', query]]), queue)
  const write = vi.fn()
  state.attach({ write, record: vi.fn() })
  return { state, write, queue }
}

test('refresh rejects changed definitions even when the display returns to the same value', async () => {
  const { state, write } = setup()
  const tickets = await state.prepareRefresh()
  state.apply([{ input: { ...position, kind: 'manual', value: '7' }, display: '7' }])
  state.apply([{ input: { ...position, kind: 'jql', value: query }, display: '7' }], false)
  write.mockClear()
  state.refresh(tickets.get('0:0')!, '99')
  expect(write).not.toHaveBeenCalled()
})

test('refresh waits for the latest save, including edits queued behind an older acknowledgement', async () => {
  const resolves: ((response: SaveCellsResponse) => void)[] = []
  const { state } = setup(() => new Promise(resolve => resolves.push(resolve)))
  const first: CellInput = { ...position, kind: 'jql', value: query }
  const second: CellInput = { ...position, kind: 'jql', value: { ...query, jql: 'status = Done' } }
  state.apply([{ input: first, display: '1' }])
  state.apply([{ input: second, display: '2' }])
  let ready = false
  const refresh = state.prepareRefresh().then(tickets => { ready = true; return tickets })
  resolves[0](ok([first]))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(ready).toBe(false)
  resolves[1](ok([second]))
  expect((await refresh).size).toBe(1)
})

test('failed and partially rejected saves prevent refresh against stale stored definitions', async () => {
  for (const save of [
    async () => { throw new Error('Offline') },
    async () => ({ results: [{ ...position, ok: false as const, error: 'Rejected' }] }),
  ]) {
    const { state } = setup(save)
    state.apply([{ input: { ...position, kind: 'jql', value: query }, display: '1' }])
    await expect(state.prepareRefresh()).rejects.toThrow('Save changes successfully')
  }
})

test('a rejected cell lets live updates through but keeps the user\'s value', async () => {
  const queue = createSaveQueue(async () => ({ results: [{ ...position, ok: false as const, error: 'Rejected' }] }))
  const state = createCellState([['7', 'b']], new Map(), queue)
  state.attach({ write: vi.fn(), record: vi.fn() })
  state.apply([{ input: { ...position, kind: 'manual', value: 'too long' }, display: 'too long' }])

  const seen = await state.prepareRemote()
  state.remote(seen, cellsToSnapshots([
    manualCell(0, 0, 'server'),
    manualCell(0, 1, 'theirs'),
  ]))

  expect(state.snapshot(position)?.display).toBe('too long')
  expect(state.snapshot({ rowIdx: 0, colIdx: 1 })?.display).toBe('theirs')
})

test('new queries, edits and disposal invalidate old tickets; refresh never supersedes an explicit query', async () => {
  const { state, write } = setup()
  const refresh = (await state.prepareRefresh()).get('0:0')!
  const first = state.beginQuery(position)
  const second = state.beginQuery(position)
  expect(state.finishQuery(first, query, 10)).toBe(false)
  state.refresh(refresh, '11')
  expect(write).not.toHaveBeenCalled()
  expect((await state.prepareRefresh()).size).toBe(0)
  expect(state.finishQuery(second, query, 20)).toBe(true)
  const third = state.beginQuery(position)
  state.invalidate(position)
  expect(state.finishQuery(third, query, 30)).toBe(false)
  const fourth = state.beginQuery(position)
  state.dispose()
  expect(state.finishQuery(fourth, query, 40)).toBe(false)
})

const base = {
  sheetId: 's1', isBold: false, isItalic: false, fontSize: null, fontColor: null, isStrikethrough: false,
  fillColor: null, hAlign: null, fontFamily: null, borders: null, updatedBy: null, updatedAt: '',
}
const manualCell = (rowIdx: number, colIdx: number, value: string) => ({ ...base, rowIdx, colIdx, kind: 'manual' as const, value })
const at = (rowIdx: number, colIdx: number) => (cell: { input: CellInput }) =>
  cell.input.rowIdx === rowIdx && cell.input.colIdx === colIdx
function remoteSetup() {
  const save = vi.fn(async (inputs: CellInput[]) => ok(inputs))
  const queue = createSaveQueue(save)
  const state = createCellState([['a', 'b']], new Map(), queue)
  const write = vi.fn()
  const record = vi.fn()
  let editing: { rowIdx: number; colIdx: number } | null = null
  state.attach({ write, record, isEditing: p => p.rowIdx === editing?.rowIdx && p.colIdx === editing?.colIdx })
  return { state, write, record, save, edit: (p: typeof editing) => { editing = p } }
}

test('cellsToSnapshots covers every cell and shows saved jql results', () => {
  const snapshots = cellsToSnapshots([
    manualCell(0, 0, 'x'),
    { ...base, rowIdx: 0, colIdx: 1, kind: 'jql', value: query, result: 53, syncedAt: null },
    { ...base, rowIdx: 0, colIdx: 2, kind: 'jql', value: query, result: null, syncedAt: null },
  ])
  expect(snapshots).toHaveLength(200 * 26)
  expect(snapshots.find(at(0, 0))).toEqual({ display: 'x', input: { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'x' } })
  expect(snapshots.find(at(0, 1))?.display).toBe('53')
  expect(snapshots.find(at(0, 2))?.display).toBe('JQL: ')
  expect(snapshots.find(at(1, 0))?.input.kind).toBe('empty')
})

test('remote cells land without being saved again or recorded for undo', async () => {
  const { state, write, record, save } = remoteSetup()
  const seen = await state.prepareRemote()
  state.remote(seen, cellsToSnapshots([manualCell(0, 0, 'new')]).filter(cell => cell.input.rowIdx === 0 && cell.input.colIdx < 2))
  expect(state.snapshot(position)?.display).toBe('new')
  // b was cleared remotely
  expect(state.snapshot({ rowIdx: 0, colIdx: 1 })?.input.kind).toBe('empty')
  expect(write).toHaveBeenCalledOnce()
  expect(write.mock.calls[0][1]).toBe('refresh')
  expect(record).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})

test('unchanged remote cells write nothing', async () => {
  const { state, write } = remoteSetup()
  state.remote(await state.prepareRemote(), [
    { display: 'a', input: { ...position, kind: 'manual', value: 'a' } },
  ])
  expect(write).not.toHaveBeenCalled()
})

test('a changed remote cell clears undo history, an unchanged one keeps it', async () => {
  const { state } = remoteSetup()
  const clearHistory = vi.fn()
  state.attach({ write: vi.fn(), record: vi.fn(), clearHistory })
  state.remote(await state.prepareRemote(), [{ display: 'a', input: { ...position, kind: 'manual', value: 'a' } }])
  expect(clearHistory).not.toHaveBeenCalled()
  // another viewer inserted a row, so this cell's text moved away
  state.remote(await state.prepareRemote(), [{ display: '', input: { ...position, kind: 'empty', value: null } }])
  expect(clearHistory).toHaveBeenCalledOnce()
})

test('a cell edited, queried or being typed in here keeps the local value', async () => {
  const { state } = remoteSetup()
  const seen = await state.prepareRemote()
  state.apply([{ input: { ...position, kind: 'manual', value: 'mine' }, display: 'mine' }])
  state.beginQuery({ rowIdx: 0, colIdx: 1 })
  state.remote(seen, [
    { display: 'theirs', input: { ...position, kind: 'manual', value: 'theirs' } },
    { display: 'theirs', input: { rowIdx: 0, colIdx: 1, kind: 'manual', value: 'theirs' } },
  ])
  expect(state.snapshot(position)?.display).toBe('mine')
  expect(state.snapshot({ rowIdx: 0, colIdx: 1 })?.display).toBe('b')

  const fresh = remoteSetup()
  fresh.edit(position)
  fresh.state.remote(await fresh.state.prepareRemote(), [
    { display: 'theirs', input: { ...position, kind: 'manual', value: 'theirs' } },
  ])
  expect(fresh.state.snapshot(position)?.display).toBe('a')
})

test('prepareRemote waits for our own pending saves first', async () => {
  const resolves: ((response: SaveCellsResponse) => void)[] = []
  const queue = createSaveQueue(() => new Promise(resolve => resolves.push(resolve)))
  const state = createCellState([['a']], new Map(), queue)
  const input: CellInput = { ...position, kind: 'manual', value: 'mine' }
  state.apply([{ input, display: 'mine' }])
  let ready = false
  const seen = state.prepareRemote().then(value => { ready = true; return value })
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(ready).toBe(false)
  resolves[0](ok([input]))
  await seen
  expect(ready).toBe(true)
})

test('a finished query and a refresh save the count as the cell result', async () => {
  const saved: CellInput[][] = []
  const { state } = setup(async inputs => { saved.push(inputs); return ok(inputs) })
  const ticket = state.beginQuery(position)
  expect(state.finishQuery(ticket, query, 22)).toBe(true)
  expect(saved[0][0]).toEqual({ ...position, kind: 'jql', value: query, result: 22 })
  // the realtime echo of our own save shows the number, not the query text
  const seen = await state.prepareRemote()
  state.remote(seen, cellsToSnapshots([{ ...base, ...position, kind: 'jql', value: query, result: 22, syncedAt: null }])
    .filter(cell => cell.input.rowIdx === 0 && cell.input.colIdx === 0))
  expect(state.snapshot(position)?.display).toBe('22')
  const tickets = await state.prepareRefresh()
  state.refresh(tickets.get('0:0')!, '23', 23)
  expect(state.snapshot(position)?.input).toMatchObject({ kind: 'jql', result: 23 })
  state.refresh(tickets.get('0:0')!, '#ERROR: bad')
  expect(state.snapshot(position)?.input).toMatchObject({ kind: 'jql', result: 23 })
})

test('cells loaded with a saved result keep it in their input', () => {
  const queue = createSaveQueue(async inputs => ok(inputs))
  const state = createCellState([['53']], new Map([['0:0', query]]), queue, new Map([['0:0', 53]]))
  expect(state.snapshot(position)?.input).toEqual({ ...position, kind: 'jql', value: query, result: 53 })
})

test('prepareRefresh and refresh skip a Jira cell that is being typed in or has a query running', async () => {
  const queue = createSaveQueue(async inputs => ok(inputs))
  const jqlCells = new Map([['0:0', query], ['0:1', query], ['0:2', query]])
  const state = createCellState([['1', '2', '3']], jqlCells, queue)
  let editing: { rowIdx: number; colIdx: number } | null = { rowIdx: 0, colIdx: 0 }
  const write = vi.fn()
  state.attach({ write, record: vi.fn(), isEditing: p => p.rowIdx === editing?.rowIdx && p.colIdx === editing?.colIdx })
  state.beginQuery({ rowIdx: 0, colIdx: 1 })

  const tickets = await state.prepareRefresh()
  expect([...tickets.keys()]).toEqual(['0:2'])

  state.refresh({ rowIdx: 0, colIdx: 0, revision: 0 }, '9', 9)
  state.refresh({ rowIdx: 0, colIdx: 1, revision: 1 }, '9', 9)
  expect(write).not.toHaveBeenCalled()

  // once the typing stops, the same cell refreshes again
  editing = null
  state.refresh({ rowIdx: 0, colIdx: 0, revision: 0 }, '9', 9)
  expect(state.snapshot({ rowIdx: 0, colIdx: 0 })?.display).toBe('9')
})

test('prepareRefresh gives no tickets once cell state is disposed', async () => {
  const { state } = setup()
  state.dispose()
  expect((await state.prepareRefresh()).size).toBe(0)
})

test('formatting a rejected cell resends its value, so it stays rejected', async () => {
  const sent: CellInput[][] = []
  const queue = createSaveQueue(async inputs => {
    sent.push(inputs)
    return { results: [{ ...position, ok: false as const, error: 'Too long' }] }
  })
  const state = createCellState([['7']], new Map(), queue)
  state.attach({ write: vi.fn(), record: vi.fn() })
  state.apply([{ input: { ...position, kind: 'manual', value: 'too long' }, display: 'too long' }])
  await new Promise(resolve => setTimeout(resolve, 0))

  state.queueFormatting([{ ...position, isBold: true }])
  await new Promise(resolve => setTimeout(resolve, 0))

  expect(sent[1]).toEqual([{ ...position, kind: 'manual', value: 'too long', isBold: true }])
  expect(queue.isRejected('0:0')).toBe(true)
})
