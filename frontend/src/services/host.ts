import { invoke } from '@forge/bridge'
import type { PingResponse, ProjectContext } from '../../../shared/api'

export const ping = () => invoke<PingResponse>('ping') as Promise<PingResponse>

export const getContext = () =>
  invoke<ProjectContext>('getContext') as Promise<ProjectContext>
