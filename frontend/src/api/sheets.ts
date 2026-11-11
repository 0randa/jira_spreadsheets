import type { RenameSheetRequest, RenameSheetResponse, DeleteSheetResponse, CreateSheetRequest, CreateSheetResponse, GetSheetResponse, ImportCsvRequest, ImportCsvResponse, ListSheetsResponse } from '../../../shared/api'
import { loadInvoke } from './bridge'

export const listSheets = async () => {
  const invoke = await loadInvoke()
  const response = await invoke<ListSheetsResponse>('listSheets')
  if ('sheets' in response) return response
  throw new Error('Unexpected worksheet response.')
}

export const createSheet = async (payload: CreateSheetRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<CreateSheetResponse>('createSheet', payload)
  if ('sheet' in response) return response
  throw new Error('Unexpected worksheet response.')
}

export const importCsv = async (payload: ImportCsvRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<ImportCsvResponse>('importCsv', payload)
  if ('sheet' in response || 'error' in response) return response
  throw new Error('Unexpected worksheet response.')
}

export const getSheet = async (sheetId: string) => {
  const invoke = await loadInvoke()
  const response = await invoke<GetSheetResponse>('getSheet', { sheetId })
  if ('sheet' in response) return response
  throw new Error('Unexpected worksheet response.')
}

export const renameSheet = async (payload: RenameSheetRequest) => {
  const invoke = await loadInvoke()
  const response = await invoke<RenameSheetResponse>('renameSheet', payload)
  if ('sheet' in response || 'error' in response) return response
  throw new Error('Unexpected worksheet response.')
}

export const deleteSheet = async (sheetId: string) => {
  const invoke = await loadInvoke()
  const response = await invoke<DeleteSheetResponse>('deleteSheet', { sheetId })
  if ('deletedSheetId' in response || 'error' in response) return response
  throw new Error('Unexpected worksheet response.')
}
