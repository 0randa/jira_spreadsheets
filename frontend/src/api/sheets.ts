// Shared API contracts: the sheet-loading response
import type { GetSheetResponse } from '../../../shared/api'

// Local bridge access: load Forge invoke when the sheet is requested
import { loadInvoke } from './bridge'

export const getSheet = async () => {
  const invoke = await loadInvoke()
  return invoke<GetSheetResponse>('getSheet') as Promise<GetSheetResponse>
}
