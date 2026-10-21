// Never enable the in-memory workspace in production, even if the flag is set.
export const isWorkspacePreview = import.meta.env.DEV && import.meta.env.VITE_WORKSPACE_PREVIEW === 'true'
