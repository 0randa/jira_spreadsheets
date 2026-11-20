import { beforeEach, expect, test, vi } from 'vitest'

const { invoke, subscribeGlobal, unsubscribe } = vi.hoisted(() => ({
  invoke: vi.fn(),
  subscribeGlobal: vi.fn(),
  unsubscribe: vi.fn(),
}))
vi.mock('@forge/bridge', () => ({ invoke, realtime: { subscribeGlobal } }))

import { subscribeSheetEvents } from '@/api/realtime'

beforeEach(() => {
  vi.clearAllMocks()
  invoke.mockResolvedValue({ channel: 'sheets:10000', token: 't', expiresAt: 99 })
  subscribeGlobal.mockResolvedValue({ unsubscribe })
})

test('subscribes to the signed channel and passes on only sheet events', async () => {
  const onEvent = vi.fn()
  const onError = vi.fn()
  const subscription = await subscribeSheetEvents(onEvent, onError)

  expect(invoke).toHaveBeenCalledWith('getRealtimeToken')
  expect(subscribeGlobal).toHaveBeenCalledWith('sheets:10000', expect.any(Function), { token: 't' })
  expect(subscription.expiresAt).toBe(99)

  const callback = subscribeGlobal.mock.calls[0][1]
  callback({ type: 'cell_changed', sheetId: 's1' })
  callback({ type: 'tabs_changed', sheetId: 's2' })
  callback({ type: 'other', sheetId: 's1' })
  callback('not an event')
  callback(undefined, new Error('lost'))
  expect(onEvent.mock.calls).toEqual([
    [{ type: 'cell_changed', sheetId: 's1' }],
    [{ type: 'tabs_changed', sheetId: 's2' }],
  ])
  expect(onError).toHaveBeenCalledOnce()

  await subscription.unsubscribe()
  expect(unsubscribe).toHaveBeenCalledOnce()
})

test('does not subscribe when the token reply has no token', async () => {
  invoke.mockResolvedValue({ error: { code: 'FORBIDDEN', message: 'No access.' } })

  await expect(subscribeSheetEvents(vi.fn(), vi.fn())).rejects.toThrow('Unexpected realtime response.')
  expect(subscribeGlobal).not.toHaveBeenCalled()
})
