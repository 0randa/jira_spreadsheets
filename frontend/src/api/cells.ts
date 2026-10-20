// Shared API contracts: cell inputs and save request/response types
import type { CellInput, SaveCellsRequest, SaveCellsResponse } from '../../../shared/api'

// Local bridge access: load Forge invoke when a save is requested
import { loadInvoke } from './bridge'

export const saveCells = async (sheetId: string, cells: CellInput[]) => {
  const invoke = await loadInvoke()
  return invoke<SaveCellsRequest, SaveCellsResponse>('saveCells', {
    sheetId,
    cells,
  }) as Promise<SaveCellsResponse>
}
