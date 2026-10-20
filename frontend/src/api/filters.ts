// Shared API contracts: filter fields and option request/response types
import type {
  FilterField,
  GetFilterOptionsRequest,
  GetFilterOptionsResponse,
} from '../../../shared/api'

// Local bridge access: load Forge invoke when options are requested
import { loadInvoke } from './bridge'

export const getFilterOptions = async (field: FilterField, query: string) => {
  const invoke = await loadInvoke()
  return invoke<GetFilterOptionsRequest, GetFilterOptionsResponse>(
    'getFilterOptions',
    { field, query },
  ) as Promise<GetFilterOptionsResponse>
}
