import type { RefreshSheetResponse } from '../../../shared/api'
import { loadInvoke } from './bridge'

/**
 * Re-runs a sheet's Jira queries.
 * calls the refreshSheet resolver
 *
 * @param sheetId the sheet to refresh
 * @returns the response with the fresh results
 * @throws if the call fails or the reply has no results
 */
export const refreshSheet = async (sheetId: string) => {
  const invoke = await loadInvoke()
  const response = await invoke<RefreshSheetResponse>('refreshSheet', { sheetId })
  if ('results' in response) return response
  throw new Error('Unexpected worksheet response.')
}
