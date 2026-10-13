import { invoke } from '@forge/bridge'
import type { PingResponse, ProjectContext, RefreshSheetResponse } from '../../../shared/api'

export const ping = () => invoke<PingResponse>('ping') as Promise<PingResponse>

export const getContext = () =>
  invoke<ProjectContext>('getContext') as Promise<ProjectContext>

export const refreshSheet = () =>
  invoke<RefreshSheetResponse>('refreshSheet') as Promise<RefreshSheetResponse>