import type { CreateSheetRequest, CreateSheetResponse, GetSheetResponse, ListSheetsResponse } from '../../../shared/api'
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

export const getSheet = async (sheetId: string) => {
  const invoke = await loadInvoke()
  const response = await invoke<GetSheetResponse>('getSheet', { sheetId })
  if ('sheet' in response) return response
  throw new Error('Unexpected worksheet response.')
}
