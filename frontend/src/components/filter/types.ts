// The invoke() types live in shared/api.ts; re-exported so the component
// imports stay short
export type {
  FilterField,
  FilterOption,
  GetFilterOptionsResponse,
} from '../../../../shared/api'
import type { FilterField, FilterOption } from '../../../../shared/api'

export type FilterState = {
  // the fields listed on the left, in order
  fields: FilterField[]
  // what's ticked for each field
  selected: Partial<Record<FilterField, FilterOption[]>>
}
