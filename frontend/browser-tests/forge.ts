// Only the external bridge is substituted. All UI, hooks and grid code are real.
export async function invoke<T>(name: string, payload?: unknown): Promise<T> {
  const response = await fetch(`/__forge/${name}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload ?? {}),
  })
  if (!response.ok) throw new Error(await response.text())
  return response.json() as Promise<T>
}
export const view = { theme: { enable: async () => {} } }
// realtime events are tested in the unit tests; here the channel just stays quiet
export const realtime = { subscribeGlobal: async () => ({ unsubscribe: () => {} }) }
