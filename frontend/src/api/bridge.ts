/**
 * Loads the Forge bridge's invoke function.
 * importing the bridge outside Jira can throw, so this keeps that failure
 * inside the caller's promise and the UI shows its ordinary request error
 *
 * @returns the bridge's invoke function
 * @throws if the bridge can't be loaded, e.g. outside Jira
 */
export const loadInvoke = async () => (await import('@forge/bridge')).invoke

/**
 * Turns on Jira's light/dark theme for the app.
 * standalone Vite has no host, embedded Vite (Forge tunnel) still enables theming
 *
 * @param standaloneDevelopment true when running outside Jira, which skips theming
 * @throws if the host doesn't answer within 8 seconds or theming fails
 */
export const enableHostTheme = async (standaloneDevelopment = false): Promise<void> => {
  if (standaloneDevelopment) return
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    // A host request can remain pending without rejecting. It must not prevent
    // React from mounting indefinitely; startup reports this failure visibly.
    await Promise.race([
      import('@forge/bridge').then(({ view }) => view.theme.enable()),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Jira theming did not respond within 8 seconds.')), 8000)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}
