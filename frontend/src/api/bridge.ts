// Importing the bridge outside Jira can throw. Keep that failure inside the
// caller's promise so the UI can display its ordinary request error state.
export const loadInvoke = async () => (await import('@forge/bridge')).invoke
