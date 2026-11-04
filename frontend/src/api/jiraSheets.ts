import type {
  AddCustomColumnRequest, CustomColumnsResponse, DeleteCustomColumnRequest, RenameCustomColumnRequest,
  SaveRowInputsRequest, SaveRowInputsResponse, SetFromJiraFilterRequest, SetFromJiraFilterResponse,
} from '../../../shared/api'
import { loadInvoke } from './bridge'

export const setFromJiraFilter = async (payload: SetFromJiraFilterRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<SetFromJiraFilterResponse>('setFromJiraFilter', payload)
  if ('rowCount' in response) return response
  throw new Error('Unexpected filter response.')
}

export const saveRowInputs = async (payload: SaveRowInputsRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<SaveRowInputsResponse>('saveRowInputs', payload)
  if ('saved' in response) return response
  throw new Error('Unexpected save response.')
}

const columnsCall = async (
  name: string,
  payload: AddCustomColumnRequest | RenameCustomColumnRequest | DeleteCustomColumnRequest,
) => {
  const invoke = await loadInvoke()
  const response = await invoke<CustomColumnsResponse>(name, payload)
  if ('customColumns' in response) return response
  throw new Error('Unexpected column response.')
}

export const addCustomColumn = (payload: AddCustomColumnRequest) => columnsCall('addCustomColumn', payload)
export const renameCustomColumn = (payload: RenameCustomColumnRequest) => columnsCall('renameCustomColumn', payload)
export const deleteCustomColumn = (payload: DeleteCustomColumnRequest) => columnsCall('deleteCustomColumn', payload)
