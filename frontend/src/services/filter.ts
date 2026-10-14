
import type { FilterField, GetFilterOptionsResponse } from '../components/filter/types'

// see services/sheet.ts for why the bridge is loaded lazily
const loadInvoke = async () => (await import('@forge/bridge')).invoke

export const getFilterOptions = async (field: FilterField, query: string) => {
  const invoke = await loadInvoke()
  return invoke<{ field: FilterField; query: string }, GetFilterOptionsResponse>(
    'getFilterOptions',
    { field, query },
  ) as Promise<GetFilterOptionsResponse>
}