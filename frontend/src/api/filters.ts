// Shared API contracts: filter fields and option request/response types
import type {
  FilterField,
  GetFilterOptionsRequest,
  GetFilterOptionsResponse,
} from '../../../shared/api'

// Local bridge access: load Forge invoke when options are requested
import { loadInvoke } from './bridge'

/**
 * Gets the values a filter field can take, for the From Jira filter builder.
 * calls the getFilterOptions resolver
 *
 * @param field which filter field to list options for
 * @param query text typed so far, to narrow the options
 * @returns the options response from the resolver
 * @throws if the call itself fails
 */
export const getFilterOptions = async (field: FilterField, query: string) => {
  const invoke = await loadInvoke()
  return invoke<GetFilterOptionsRequest, GetFilterOptionsResponse>(
    'getFilterOptions',
    { field, query },
  ) as Promise<GetFilterOptionsResponse>
}
