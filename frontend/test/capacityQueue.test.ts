import { afterEach, expect, test, vi } from 'vitest'
import { createRowInputQueue } from '@/features/capacity/capacityQueue'
import type { SaveRowInputsResponse } from '../../shared/api'

afterEach(() => {
  vi.useRealTimers()
})

test('a failed value survives a newer formatting-only edit to the same cell', async () => {
  vi.useFakeTimers()
  let rejectFirst: (error: Error) => void = () => {}
  const save = vi.fn((): Promise<SaveRowInputsResponse> => new Promise((_resolve, reject) => {
    rejectFirst = reject
  }))
  const queue = createRowInputQueue(save)

  // type hours, then bold the same cell while that save is still in flight
  queue.enqueue([{ rowKey: 'alana', columnKey: 'available', value: 30 }])
  queue.enqueue([{ rowKey: 'alana', columnKey: 'available', format: { isBold: true } }])
  rejectFirst(new Error('Sheet busy'))

  // fake timers keep the retry waiting, so only the merged edit is left
  await vi.waitFor(() => expect(queue.unsaved()).toEqual([
    { rowKey: 'alana', columnKey: 'available', value: 30, format: { isBold: true } },
  ]))
  expect(save).toHaveBeenCalledTimes(1)
  queue.dispose()
})
