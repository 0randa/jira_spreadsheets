// Shared API contracts: refreshed query counts and errors
import type { RefreshSheetResponse } from '../../../shared/api'

// Local bridge access: load Forge invoke when the sheet refreshes
import { loadInvoke } from './bridge'

export const refreshSheet = async () => {
  const invoke = await loadInvoke()
  return invoke<RefreshSheetResponse>('refreshSheet') as Promise<RefreshSheetResponse>
}
