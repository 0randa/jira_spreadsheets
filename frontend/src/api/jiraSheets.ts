import type {
  AddCustomColumnRequest, CustomColumnsResponse, DeleteCustomColumnRequest, RenameCustomColumnRequest,
  SaveRowInputsRequest, SaveRowInputsResponse, SetFromJiraFilterRequest, SetFromJiraFilterResponse,
} from '../../../shared/api'
import { loadInvoke } from './bridge'

/**
 * Sets the Basic or Raw JQL filter on a From Jira sheet.
 * calls the setFromJiraFilter resolver
 *
 * @param payload the sheet id and the new filter
 * @returns the response with the new row count
 * @throws if the call fails or the reply has no rowCount
 */
export const setFromJiraFilter = async (payload: SetFromJiraFilterRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<SetFromJiraFilterResponse>('setFromJiraFilter', payload)
  if ('rowCount' in response) return response
  throw new Error('Unexpected filter response.')
}

/**
 * Saves the editable custom-column values on a From Jira sheet.
 * calls the saveRowInputs resolver
 *
 * @param payload the sheet id and the changed row inputs
 * @returns the response saying what was saved
 * @throws if the call fails or the reply has no saved field
 */
export const saveRowInputs = async (payload: SaveRowInputsRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<SaveRowInputsResponse>('saveRowInputs', payload)
  if ('saved' in response) return response
  throw new Error('Unexpected save response.')
}

/**
 * Runs one of the custom-column resolvers and checks the reply.
 * add, rename and delete all answer with the full column list
 *
 * @param name the resolver to call, e.g. addCustomColumn
 * @param payload the request for that resolver
 * @returns the sheet's custom columns after the change
 * @throws if the call fails or the reply has no customColumns
 */
const columnsCall = async (
  name: string,
  payload: AddCustomColumnRequest | RenameCustomColumnRequest | DeleteCustomColumnRequest,
) => {
  const invoke = await loadInvoke()
  const response = await invoke<CustomColumnsResponse>(name, payload)
  if ('customColumns' in response) return response
  throw new Error('Unexpected column response.')
}

/**
 * Adds a custom column to a From Jira sheet.
 * calls the addCustomColumn resolver
 *
 * @param payload the sheet id and the new column
 * @returns the custom columns after the add
 * @throws if the call fails or the reply is unexpected
 */
export const addCustomColumn = (payload: AddCustomColumnRequest) => columnsCall('addCustomColumn', payload)

/**
 * Renames a custom column on a From Jira sheet.
 * calls the renameCustomColumn resolver
 *
 * @param payload the sheet id, the column and its new name
 * @returns the custom columns after the rename
 * @throws if the call fails or the reply is unexpected
 */
export const renameCustomColumn = (payload: RenameCustomColumnRequest) => columnsCall('renameCustomColumn', payload)

/**
 * Deletes a custom column from a From Jira sheet.
 * calls the deleteCustomColumn resolver
 *
 * @param payload the sheet id and the column to remove
 * @returns the custom columns after the delete
 * @throws if the call fails or the reply is unexpected
 */
export const deleteCustomColumn = (payload: DeleteCustomColumnRequest) => columnsCall('deleteCustomColumn', payload)
