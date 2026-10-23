// Importing the bridge outside Jira can throw. Keep that failure inside the
// caller's promise so the UI can display its ordinary request error state.
export const loadInvoke = async () => (await import('@forge/bridge')).invoke

/** Standalone Vite has no host. Embedded Vite (Forge tunnel) still enables theming. */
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
