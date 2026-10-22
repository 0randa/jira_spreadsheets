import type { RefreshSheetResponse } from '../../../shared/api'
import { loadInvoke } from './bridge'

export const refreshSheet = async (sheetId: string) => {
  const invoke = await loadInvoke()
  const response = await invoke<RefreshSheetResponse>('refreshSheet', { sheetId })
  if ('results' in response) return response
  throw new Error('Unexpected worksheet response.')
}
