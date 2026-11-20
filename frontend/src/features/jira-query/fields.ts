// Local frontend types: field configuration, options, and filter selections
import type { FilterField, FilterOption, FilterState, Metric } from './types'

/** How one filter field behaves. */
type FieldConfig = {
  label: string
  // the backend searches as you type. otherwise the whole list is loaded
  // once and the search box narrows it down here
  remoteSearch: boolean
  // choices that are always on top and go in the JQL as-is, not quoted
  pinned: FilterOption[]
}

/** JQL word for a field with no value. */
const EMPTY = 'EMPTY'

/** JQL function for whoever is viewing. */
const CURRENT_USER = 'currentUser()'

/** Label, search style and pinned choices for each filter field. */
export const FIELD_CONFIG: Record<FilterField, FieldConfig> = {
  parent: {
    label: 'Parent',
    remoteSearch: true,
    pinned: [{ value: EMPTY, label: 'No parent' }],
  },
  assignee: {
    label: 'Assignee',
    remoteSearch: true,
    pinned: [
      { value: CURRENT_USER, label: 'Current user' },
      { value: EMPTY, label: 'Unassigned' },
    ],
  },
  status: { label: 'Status', remoteSearch: false, pinned: [] },
  type: { label: 'Work type', remoteSearch: false, pinned: [] },
  labels: { label: 'Labels', remoteSearch: false, pinned: [] },
  priority: { label: 'Priority', remoteSearch: false, pinned: [] },
  reporter: {
    label: 'Reporter',
    remoteSearch: true,
    pinned: [{ value: CURRENT_USER, label: 'Current user' }],
  },
  component: { label: 'Components', remoteSearch: false, pinned: [] },
  fixVersion: { label: 'Fix versions', remoteSearch: false, pinned: [] },
}

/** The fields Jira's list view starts with. */
export const DEFAULT_FIELDS: FilterField[] = [
  'parent',
  'assignee',
  'status',
  'type',
  'labels',
]

/** The fields offered under "Add field". */
export const EXTRA_FIELDS: FilterField[] = [
  'priority',
  'reporter',
  'component',
  'fixVersion',
]

/** A filter with the default fields and nothing ticked. */
export const EMPTY_FILTER: FilterState = { fields: DEFAULT_FIELDS, selected: {}, metric: null }

/**
 * The Basic filter's metric dropdown choices.
 * the description is shown in the Insert Metric tooltip and under the dropdown
 */
export const METRIC_OPTIONS: { label: string; value: Metric; description: string }[] = [
  { label: 'Count of work items', value: 'count', description: 'How many work items match.' },
  { label: 'Story points', value: 'storyPoints', description: 'The total story points of those work items.' },
  { label: 'Time taken', value: 'timeSpent', description: 'The total time logged on them, in hours.' },
]

/**
 * Counts the fields that have something ticked.
 *
 * @param filter the filter state
 * @returns how many fields have a selection
 */
export const countActiveFields = ({ fields, selected }: FilterState) =>
  fields.filter((field) => (selected[field]?.length ?? 0) > 0).length
