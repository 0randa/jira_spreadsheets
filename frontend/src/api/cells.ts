// Shared API contracts: cell inputs and save request/response types
import type { CellInput, SaveCellsRequest, SaveCellsResponse } from '../../../shared/api'

// Local bridge access: load Forge invoke when a save is requested
import { loadInvoke } from './bridge'

/**
 * Saves edited cells on a sheet.
 * calls the saveCells resolver, so the caller must check the response
 * before treating the edit as saved
 *
 * @param sheetId the sheet being edited
 * @param cells the changed cells
 * @returns the save response from the resolver
 * @throws if the call itself fails
 */
export const saveCells = async (sheetId: string, cells: CellInput[]) => {
  const invoke = await loadInvoke()
  return invoke<SaveCellsRequest, SaveCellsResponse>('saveCells', {
    sheetId,
    cells,
  }) as Promise<SaveCellsResponse>
}
