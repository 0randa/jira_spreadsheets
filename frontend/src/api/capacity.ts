import type { ListSprintsResponse, RowInput, SaveRowInputsResponse } from '../../../shared/api'
import { loadInvoke } from './bridge'

export const listSprints = async () => {
  const invoke = await loadInvoke()
  const response = await invoke<ListSprintsResponse>('listSprints')
  if ('sprints' in response) return response
  throw new Error('Unexpected sprint response.')
}

export const saveRowInputs = async (sheetId: string, inputs: RowInput[]) => {
  const invoke = await loadInvoke()
  const response = await invoke<SaveRowInputsResponse>('saveRowInputs', { sheetId, inputs })
  if ('saved' in response) return response
  throw new Error('Unexpected save response.')
}