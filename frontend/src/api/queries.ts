// Shared API contracts: query request and count response types
import type { RunQueryRequest, RunQueryResponse } from '../../../shared/api'

// Local bridge access: load Forge invoke when a query runs
import { loadInvoke } from './bridge'

export const runQuery = async (request: RunQueryRequest) => {
  const invoke = await loadInvoke()
  return invoke<RunQueryRequest, RunQueryResponse>('runQuery', request) as Promise<RunQueryResponse>
}
