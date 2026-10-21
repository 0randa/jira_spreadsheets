// Shared API contracts: filter types used locally and re-exported for the UI
import type { FilterField, FilterOption } from '../../../../shared/api'

export type {
  FilterField,
  FilterOption,
  GetFilterOptionsResponse,
} from '../../../../shared/api'

export type FilterState = {
  // the fields listed on the left, in order
  fields: FilterField[]
  // what's ticked for each field
  selected: Partial<Record<FilterField, FilterOption[]>>
}

export type FilterProps = {
  value: FilterState
  onChange: (next: FilterState) => void
  unavailableReason?: string
}

export type QueryTab = 'basic' | 'jql'

export type JqlEditorProps = {
  onRunJql: (jql: string) => Promise<void>
  unavailableReason?: string
}
