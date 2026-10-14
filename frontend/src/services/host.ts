import { invoke } from '@forge/bridge'
import type {
  PingResponse,
  ProjectContext,
  RefreshSheetResponse,
  RunQueryRequest,
  RunQueryResponse,
} from '../../../shared/api'

export const ping = () => invoke<PingResponse>('ping') as Promise<PingResponse>

export const getContext = () =>
  invoke<ProjectContext>('getContext') as Promise<ProjectContext>

export const refreshSheet = () =>
  invoke<RefreshSheetResponse>('refreshSheet') as Promise<RefreshSheetResponse>

export const runQuery = (request: RunQueryRequest) =>
  invoke<RunQueryResponse>('runQuery', request) as Promise<RunQueryResponse>