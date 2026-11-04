// Shared API contracts: filter types used locally and re-exported for the UI
import type { FilterField, FilterOption, Metric } from '../../../../shared/api'

export type {
  FilterField,
  FilterOption,
  GetFilterOptionsResponse,
  Metric,
} from '../../../../shared/api'

export type FilterState = {
  // the fields listed on the left, in order
  fields: FilterField[]
  // what's ticked for each field
  selected: Partial<Record<FilterField, FilterOption[]>>
  // what the cell shows for the matching work items; null until the user picks one
  metric: Metric | null
}

export type FilterProps = {
  value: FilterState
  onChange: (next: FilterState) => void
}

export const METRIC_REQUIRED = 'Select a metric before inserting.'

export type QueryTab = 'basic' | 'jql'

export type RunJqlProps = {
  // metric is null when the dialog hides Metric, e.g. a From Jira sheet filter
  onRunJql: (jql: string, metric: Metric | null) => Promise<void>
}

export type JqlEditorProps = {
  jql: string
  onJqlChange: (jql: string) => void
  error: string | null
  isRunning: boolean
}
