import type {
  CellInput,
  GetSheetResponse,
  SaveCellsRequest,
  SaveCellsResponse,
} from '../../../shared/api'

// @forge/bridge throws when it loads outside Jira, so load it lazily.
// that way a missing bridge is a rejected promise the UI can show
const loadInvoke = async () => (await import('@forge/bridge')).invoke

export const getSheet = async () => {
  const invoke = await loadInvoke()
  return invoke<GetSheetResponse>('getSheet') as Promise<GetSheetResponse>
}

export const saveCells = async (sheetId: string, cells: CellInput[]) => {
  const invoke = await loadInvoke()
  return invoke<SaveCellsRequest, SaveCellsResponse>('saveCells', {
    sheetId,
    cells,
  }) as Promise<SaveCellsResponse>
}
