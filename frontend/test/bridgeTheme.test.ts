import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { enableHostTheme } from '@/api/bridge'

const { enable } = vi.hoisted(() => ({ enable: vi.fn() }))
vi.mock('@forge/bridge', () => ({ view: { theme: { enable } } }))

beforeEach(() => { enable.mockReset() })
afterEach(() => { vi.useRealTimers() })

test('standalone Vite does not require the Forge host', async () => {
  await enableHostTheme(true)
  expect(enable).not.toHaveBeenCalled()
})

test('host initialisation waits for theming to finish', async () => {
  let finish!: () => void
  enable.mockReturnValue(new Promise<void>((resolve) => { finish = resolve }))
  const completed = vi.fn()
  const startup = enableHostTheme().then(completed)
  await vi.waitFor(() => expect(enable).toHaveBeenCalledOnce())
  expect(completed).not.toHaveBeenCalled()
  finish()
  await startup
  expect(completed).toHaveBeenCalledOnce()
})

test('a genuine host failure reaches the startup error handler', async () => {
  const failure = new Error('Host theme unavailable')
  enable.mockRejectedValue(failure)
  await expect(enableHostTheme()).rejects.toBe(failure)
})

test('a host call that never settles cannot block startup indefinitely', async () => {
  vi.useFakeTimers()
  enable.mockReturnValue(new Promise<void>(() => {}))
  const failure = expect(enableHostTheme()).rejects.toThrow('Jira theming did not respond within 8 seconds.')
  await vi.advanceTimersByTimeAsync(8000)
  await failure
  expect(vi.getTimerCount()).toBe(0)
})

test('successful theme initialisation clears the startup deadline', async () => {
  vi.useFakeTimers()
  enable.mockResolvedValue(undefined)
  await enableHostTheme()
  expect(vi.getTimerCount()).toBe(0)
})
