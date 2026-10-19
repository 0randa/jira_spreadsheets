// Shared API contracts: host health and project context responses
import type { PingResponse, ProjectContext } from '../../../shared/api'

// Local bridge access: load Forge invoke when a host helper is called
import { loadInvoke } from './bridge'

// Retained helpers; the current single-sheet screen does not call them.
export const ping = async () => {
  const invoke = await loadInvoke()
  return invoke<PingResponse>('ping') as Promise<PingResponse>
}

export const getContext = async () => {
  const invoke = await loadInvoke()
  return invoke<ProjectContext>('getContext') as Promise<ProjectContext>
}
