// Only the external bridge is substituted. All UI, hooks and grid code are real.
export async function invoke<T>(name: string, payload?: unknown): Promise<T> {
  const response = await fetch(`/__forge/${name}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload ?? {}),
  })
  if (!response.ok) throw new Error(await response.text())
  return response.json() as Promise<T>
}
export const view = { theme: { enable: async () => {} } }
/** A realtime listener, as the app hands it to subscribeGlobal. */
type RealtimeListener = (payload: unknown, error?: unknown) => void

// the channel stays quiet unless a test calls window.fireRealtime(payload)
export const realtime = {
  subscribeGlobal: async (_channel: string, onEvent: RealtimeListener) => {
    (window as unknown as { fireRealtime: RealtimeListener }).fireRealtime = onEvent
    return { unsubscribe: () => {} }
  },
}
