// Shared API contracts: filter types used locally and re-exported for the UI
import type { FilterField, FilterOption, Metric } from '../../../../shared/api'

export type {
  FilterField,
  FilterOption,
  GetFilterOptionsResponse,
  Metric,
} from '../../../../shared/api'

/** What the Basic filter holds: its fields, what's ticked and the metric. */
export type FilterState = {
  // the fields listed on the left, in order
  fields: FilterField[]
  // what's ticked for each field
  selected: Partial<Record<FilterField, FilterOption[]>>
  // what the cell shows for the matching work items; null until the user picks one
  metric: Metric | null
}

/** Props for a part of the filter: the state and how to change it. */
export type FilterProps = {
  value: FilterState
  onChange: (next: FilterState) => void
}

/** The error shown when Insert is pressed with no metric picked. */
export const METRIC_REQUIRED = 'Select a metric before inserting.'

/** The two tabs of the query panel. */
export type QueryTab = 'basic' | 'jql'

/** Props for running a JQL query from the dialog. */
export type RunJqlProps = {
  // metric is null when the dialog hides Metric, e.g. a From Jira sheet filter
  onRunJql: (jql: string, metric: Metric | null) => Promise<void>
}

/** The JQL editor's props. */
export type JqlEditorProps = {
  jql: string
  onJqlChange: (jql: string) => void
  error: string | null
  isRunning: boolean
}
