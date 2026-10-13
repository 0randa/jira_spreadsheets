// Mirrors src/types/filter.ts on the backend.
// No @forge/bridge import here, so tests can load it outside Jira.

export type FilterField =
  | 'parent'
  | 'assignee'
  | 'status'
  | 'type'
  | 'labels'
  | 'priority'
  | 'reporter'
  | 'component'
  | 'fixVersion'

export type FilterOption = {
  // what goes in the JQL, e.g. a status name, an accountId or an issue key
  value: string
  label: string
  // statuses only: Jira's status category key (new, indeterminate, done)
  category?: string
}

export type GetFilterOptionsResponse = {
  options: FilterOption[]
}

export type FilterState = {
  // the fields listed on the left, in order
  fields: FilterField[]
  // what's ticked for each field
  selected: Partial<Record<FilterField, FilterOption[]>>
}
