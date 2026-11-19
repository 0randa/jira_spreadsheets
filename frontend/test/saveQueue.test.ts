// Vitest: assertions for ordered saves and retry handling
import { test, expect } from 'vitest'

// Frontend save logic and types: exercise the queue with controlled requests
import { createSaveQueue } from '@/features/grid/saveQueue'
import type { SaveStatus } from '@/features/grid/saveQueue'
import type { CellInput, SaveCellsResponse } from '@/features/grid/types'

const manual = (rowIdx: number, colIdx: number, value: string): CellInput => ({
  rowIdx,
  colIdx,
  kind: 'manual',
  value,
})

const allOk = (inputs: CellInput[]): SaveCellsResponse => ({
  results: inputs.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true })),
})

// a fake save that we finish by hand, so we control the timing
const fakeSave = () => {
  const calls: {
    inputs: CellInput[]
    resolve: (res: SaveCellsResponse) => void
    reject: (err: Error) => void
  }[] = []
  const save = (inputs: CellInput[]) =>
    new Promise<SaveCellsResponse>((resolve, reject) => {
      calls.push({ inputs, resolve, reject })
    })
  return { save, calls }
}

const settle = () => new Promise((done) => setTimeout(done, 0))

test('an old acknowledgement cannot report a newer queued edit as saved', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)
  const statuses: SaveStatus[] = []
  queue.onChange(status => statuses.push(status))
  queue.enqueue([manual(0, 0, 'old')])
  queue.enqueue([manual(0, 0, 'new')])
  calls[0].resolve(allOk(calls[0].inputs))
  await settle()
  expect(statuses.every(status => status.unsaved)).toBe(true)
  calls[1].resolve(allOk(calls[1].inputs))
  await settle()
  expect(statuses.at(-1)?.unsaved).toBe(false)
})

test('an error names a cell past column Z with two letters', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)
  const statuses: SaveStatus[] = []
  queue.onChange(status => statuses.push(status))
  queue.enqueue([manual(4, 27, 'keep')])
  calls[0].resolve({ results: [] })
  await settle()
  expect(statuses.at(-1)?.error).toContain('No save acknowledgement for AB5')
})

test('a missing acknowledgement remains unsaved and retryable without a retry loop', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)
  const statuses: SaveStatus[] = []
  queue.onChange(status => statuses.push(status))
  queue.enqueue([manual(0, 0, 'keep')])
  calls[0].resolve({ results: [] })
  await settle()
  expect(calls).toHaveLength(1)
  expect(statuses.at(-1)).toMatchObject({ unsaved: true, retryable: true, saving: false })
  expect(statuses.at(-1)?.error).toContain('No save acknowledgement for A1')
  queue.retry()
  calls[1].resolve(allOk(calls[1].inputs))
  await settle()
  expect(statuses.at(-1)?.unsaved).toBe(false)
})

test('sends the first edit straight away', () => {
  const { save, calls } = fakeSave()
  createSaveQueue(save).enqueue([manual(0, 0, 'a')])
  expect(calls).toHaveLength(1)
  expect(calls[0].inputs).toEqual([manual(0, 0, 'a')])
})

test('merges edits made during a save into one batch, last edit wins', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(0, 0, 'a')])
  queue.enqueue([manual(0, 1, 'b')])
  queue.enqueue([manual(0, 1, 'c'), manual(0, 2, 'd')])
  expect(calls).toHaveLength(1)

  calls[0].resolve(allOk(calls[0].inputs))
  await settle()

  expect(calls).toHaveLength(2)
  expect(calls[1].inputs).toEqual([manual(0, 1, 'c'), manual(0, 2, 'd')])
})

test('a failed save does not stop later saves', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(0, 0, 'a')])
  calls[0].reject(new Error('SQL down'))
  await settle()

  queue.enqueue([manual(1, 0, 'b')])
  expect(calls).toHaveLength(2)
  // the failed cell goes again with the new one
  expect(calls[1].inputs).toEqual([manual(0, 0, 'a'), manual(1, 0, 'b')])
})

test('retry resends a failed batch', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(0, 0, 'a')])
  calls[0].reject(new Error('SQL down'))
  await settle()
  expect(calls).toHaveLength(1)

  queue.retry()
  expect(calls).toHaveLength(2)
  expect(calls[1].inputs).toEqual([manual(0, 0, 'a')])
})

test('a retry never overwrites a newer edit to the same cell', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(0, 0, 'old')])
  queue.enqueue([manual(0, 0, 'new')])
  calls[0].reject(new Error('SQL down'))
  await settle()

  queue.retry()
  expect(calls[1].inputs).toEqual([manual(0, 0, 'new')])
})

test('reports the error until the failed cells save', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)
  const statuses: SaveStatus[] = []
  queue.onChange((status) => statuses.push(status))

  queue.enqueue([manual(0, 0, 'a')])
  calls[0].reject(new Error('SQL down'))
  await settle()
  expect(statuses.at(-1)).toEqual({ pending: true, saving: false, unsaved: true, retryable: true, error: 'SQL down' })

  queue.retry()
  calls[1].resolve(allOk(calls[1].inputs))
  await settle()
  expect(statuses.at(-1)).toEqual({ pending: false, saving: false, unsaved: false, retryable: false, error: null })
})

test('a cell the backend rejects keeps its error until it is fixed', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)
  const statuses: SaveStatus[] = []
  queue.onChange((status) => statuses.push(status))

  queue.enqueue([manual(0, 0, 'too long')])
  calls[0].resolve({
    results: [{ rowIdx: 0, colIdx: 0, ok: false, error: 'Cell value is too long.' }],
  })
  await settle()
  expect(statuses.at(-1)?.error).toBe('A1: Cell value is too long.')

  // saving another cell doesn't clear A1's error
  queue.enqueue([manual(1, 1, 'b')])
  calls[1].resolve(allOk(calls[1].inputs))
  await settle()
  expect(statuses.at(-1)?.error).toBe('A1: Cell value is too long.')

  queue.enqueue([manual(0, 0, 'short')])
  calls[2].resolve(allOk(calls[2].inputs))
  await settle()
  expect(statuses.at(-1)).toEqual({ pending: false, saving: false, unsaved: false, retryable: false, error: null })
})

test('a rejected cell only blocks callers that need every save, not live updates', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(0, 0, 'too long')])
  calls[0].resolve({
    results: [{ rowIdx: 0, colIdx: 0, ok: false, error: 'Cell value is too long.' }],
  })
  await settle()

  expect(queue.isRejected('0:0')).toBe(true)
  await expect(queue.whenSaved(true)).resolves.toBeUndefined()
  await expect(queue.whenSaved()).rejects.toThrow('Save changes successfully')
})

test('a network failure blocks even live updates, since it will be resent', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(0, 0, 'a')])
  calls[0].reject(new Error('offline'))
  await settle()

  expect(queue.isRejected('0:0')).toBe(false)
  await expect(queue.whenSaved(true)).rejects.toThrow('Save changes successfully')
})

test('a response with no results list counts as a failed save, not a stuck one', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)
  const statuses: SaveStatus[] = []
  queue.onChange(status => statuses.push(status))

  queue.enqueue([manual(0, 0, 'a')])
  calls[0].resolve({} as SaveCellsResponse)
  await settle()

  const last = statuses.at(-1)
  expect(last?.saving).toBe(false)
  expect(last?.retryable).toBe(true)
  expect(last?.error).not.toBeNull()
})

test('formatting and an edit to one cell made during a save go out together', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(5, 5, 'first')])
  queue.enqueue([{ rowIdx: 0, colIdx: 0, isBold: true }])
  queue.enqueue([manual(0, 0, 'typed')])
  calls[0].resolve(allOk(calls[0].inputs))
  await settle()

  expect(calls[1].inputs).toEqual([{ rowIdx: 0, colIdx: 0, isBold: true, kind: 'manual', value: 'typed' }])
})

test('a new value replaces an old one whole, so a Jira count does not stick to text', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(5, 5, 'first')])
  queue.enqueue([{ rowIdx: 0, colIdx: 0, kind: 'jql', value: { jql: '', metric: 'count' }, result: 4 }])
  queue.enqueue([manual(0, 0, 'text')])
  calls[0].resolve(allOk(calls[0].inputs))
  await settle()

  expect(calls[1].inputs).toEqual([manual(0, 0, 'text')])
})

test('a failed format batch goes back under a newer edit to the same cell', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([{ rowIdx: 0, colIdx: 0, fillColor: '#ABCDEF' }])
  queue.enqueue([manual(0, 0, 'typed')])
  calls[0].reject(new Error('offline'))
  await settle()
  queue.retry()

  expect(calls[1].inputs).toEqual([{ rowIdx: 0, colIdx: 0, fillColor: '#ABCDEF', kind: 'manual', value: 'typed' }])
})

test('bold then two quick edits during a save keeps the bold', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(5, 5, 'first')])
  queue.enqueue([{ rowIdx: 0, colIdx: 0, isBold: true }])
  queue.enqueue([manual(0, 0, 'x')])
  queue.enqueue([manual(0, 0, 'y')])
  calls[0].resolve(allOk(calls[0].inputs))
  await settle()

  expect(calls[1].inputs).toEqual([{ rowIdx: 0, colIdx: 0, isBold: true, kind: 'manual', value: 'y' }])
})

test('isWaiting covers queued and in-flight cells, not saved ones', async () => {
  const { save, calls } = fakeSave()
  const queue = createSaveQueue(save)

  queue.enqueue([manual(0, 0, 'a')])
  expect(queue.isWaiting('0:0')).toBe(true)
  calls[0].resolve(allOk(calls[0].inputs))
  await settle()
  expect(queue.isWaiting('0:0')).toBe(false)
})
