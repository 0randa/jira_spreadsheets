import type { RenameSheetRequest, RenameSheetResponse, DeleteSheetResponse, DeleteRowsResponse, DeleteColumnsResponse, InsertRowsResponse, InsertColumnsResponse, CreateSheetRequest, CreateSheetResponse, GetSheetResponse, ImportCsvRequest, MarkSheetSeenResponse, ImportCsvResponse, ListSheetsResponse } from '../../../shared/api'
import { loadInvoke } from './bridge'

/**
 * Lists this project's worksheets.
 * calls the listSheets resolver
 *
 * @returns the sheet list response
 * @throws if the call fails or the reply has no sheets
 */
export const listSheets = async () => {
  const invoke = await loadInvoke()
  const response = await invoke<ListSheetsResponse>('listSheets')
  if ('sheets' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Creates a worksheet.
 * calls the createSheet resolver
 *
 * @param payload the sheet type and its settings
 * @returns the response holding the new sheet
 * @throws if the call fails or the reply has no sheet
 */
export const createSheet = async (payload: CreateSheetRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<CreateSheetResponse>('createSheet', payload)
  if ('sheet' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Creates an Import CSV worksheet from CSV text.
 * calls the importCsv resolver
 *
 * @param payload the sheet name and the CSV contents
 * @returns the new sheet, or the resolver's error response for a bad file
 * @throws if the call fails or the reply is neither
 */
export const importCsv = async (payload: ImportCsvRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<ImportCsvResponse>('importCsv', payload)
  if ('sheet' in response || 'error' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Loads one worksheet with its cells.
 * calls the getSheet resolver
 *
 * @param sheetId the sheet to load
 * @returns the response holding the whole sheet
 * @throws if the call fails or the reply has no sheet
 */
export const getSheet = async (sheetId: string) => {
  const invoke = await loadInvoke()
  const response = await invoke<GetSheetResponse>('getSheet', { sheetId })
  if ('sheet' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Records that this user has seen a sheet.
 * call it after the sheet is on screen, so the next visit can say what changed
 *
 * @param sheetId the sheet now showing
 * @returns { ok: true }
 * @throws if the call fails or the response isn't the expected shape
 */
export const markSheetSeen = async (sheetId: string) => {
  const invoke = await loadInvoke()
  const response = await invoke<MarkSheetSeenResponse>('markSheetSeen', { sheetId })
  if ('ok' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Renames a worksheet.
 * calls the renameSheet resolver
 *
 * @param payload the sheet id and the new name
 * @returns the renamed sheet, or the resolver's error response, e.g. a name clash
 * @throws if the call fails or the reply is neither
 */
export const renameSheet = async (payload: RenameSheetRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<RenameSheetResponse>('renameSheet', payload)
  if ('sheet' in response || 'error' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Deletes some rows on a Blank Grid or Import CSV sheet. Later rows move up.
 *
 * @param sheetId the sheet to change
 * @param startRow the first row to delete, 0-based
 * @param count how many rows, at least 1
 * @returns the whole sheet after the delete, like getSheet
 * @throws if the call fails or the response isn't the expected shape
 */
export const deleteRows = async (sheetId: string, startRow: number, count: number) => {
  const invoke = await loadInvoke()
  const response = await invoke<DeleteRowsResponse>('deleteRows', { sheetId, startRow, count })
  if ('sheet' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Deletes some columns on a Blank Grid or Import CSV sheet. Later columns move left.
 *
 * @param sheetId the sheet to change
 * @param startCol the first column to delete, 0-based
 * @param count how many columns, at least 1
 * @returns the whole sheet after the delete, like getSheet
 * @throws if the call fails or the response isn't the expected shape
 */
export const deleteColumns = async (sheetId: string, startCol: number, count: number) => {
  const invoke = await loadInvoke()
  const response = await invoke<DeleteColumnsResponse>('deleteColumns', { sheetId, startCol, count })
  if ('sheet' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Inserts blank rows on a Blank Grid or Import CSV sheet. Rows from there on move down.
 * the grid stays 200 rows, so it fails if the last rows aren't blank
 *
 * @param sheetId the sheet to change
 * @param startRow where the new rows go, 0-based
 * @param count how many rows, at least 1
 * @returns the whole sheet after the insert, like getSheet
 * @throws if the call fails or the response isn't the expected shape
 */
export const insertRows = async (sheetId: string, startRow: number, count: number) => {
  const invoke = await loadInvoke()
  const response = await invoke<InsertRowsResponse>('insertRows', { sheetId, startRow, count })
  if ('sheet' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Inserts blank columns on a Blank Grid or Import CSV sheet. Columns from there on move right.
 * the grid stays 26 columns, so it fails if the last columns aren't blank
 *
 * @param sheetId the sheet to change
 * @param startCol where the new columns go, 0-based
 * @param count how many columns, at least 1
 * @returns the whole sheet after the insert, like getSheet
 * @throws if the call fails or the response isn't the expected shape
 */
export const insertColumns = async (sheetId: string, startCol: number, count: number) => {
  const invoke = await loadInvoke()
  const response = await invoke<InsertColumnsResponse>('insertColumns', { sheetId, startCol, count })
  if ('sheet' in response) return response
  throw new Error('Unexpected worksheet response.')
}

/**
 * Deletes a worksheet and its data.
 * calls the deleteSheet resolver
 *
 * @param sheetId the sheet to delete
 * @returns the deleted sheet's id, or the resolver's error response
 * @throws if the call fails or the reply is neither
 */
export const deleteSheet = async (sheetId: string) => {
  const invoke = await loadInvoke()
  const response = await invoke<DeleteSheetResponse>('deleteSheet', { sheetId })
  if ('deletedSheetId' in response || 'error' in response) return response
  throw new Error('Unexpected worksheet response.')
}
