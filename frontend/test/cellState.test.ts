import { expect, test, vi } from 'vitest'
import { createCellState } from '@/features/grid/cellState'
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
