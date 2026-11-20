// Shared API contracts: query request and count response types
import type { RunQueryRequest, RunQueryResponse } from '../../../shared/api'

// Local bridge access: load Forge invoke when a query runs
import { loadInvoke } from './bridge'

/**
 * Runs a Jira query for a cell.
 * calls the runQuery resolver
 *
 * @param request the query to run and which cell it is for
 * @returns the query response from the resolver
 * @throws if the call itself fails
 */
export const runQuery = async (request: RunQueryRequest) => {
  const invoke = await loadInvoke()
  return invoke<RunQueryRequest, RunQueryResponse>('runQuery', request) as Promise<RunQueryResponse>
}
