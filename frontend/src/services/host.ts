import { invoke } from '@forge/bridge'

export type PingResponse = { ok: true }

export type ProjectContext = {
  projectId: string
  projectKey: string
  accountId: string | null
}

export const ping = () => invoke<PingResponse>('ping') as Promise<PingResponse>

export const getContext = () =>
  invoke<ProjectContext>('getContext') as Promise<ProjectContext>
