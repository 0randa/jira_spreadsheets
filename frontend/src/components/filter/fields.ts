import type { FilterField, FilterOption, FilterState } from './types'

type FieldConfig = {
  label: string
  // the backend searches as you type. otherwise the whole list is loaded
  // once and the search box narrows it down here
  remoteSearch: boolean
  // choices that are always on top and go in the JQL as-is, not quoted
  pinned: FilterOption[]
}

const EMPTY = 'EMPTY'
const CURRENT_USER = 'currentUser()'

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

// the fields Jira's list view starts with
export const DEFAULT_FIELDS: FilterField[] = [
  'parent',
  'assignee',
  'status',
  'type',
  'labels',
]

// offered under "Add field"
export const EXTRA_FIELDS: FilterField[] = [
  'priority',
  'reporter',
  'component',
  'fixVersion',
]

export const EMPTY_FILTER: FilterState = { fields: DEFAULT_FIELDS, selected: {} }

const quote = (value: string) =>
  `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

const isPinned = (field: FilterField, value: string) =>
  FIELD_CONFIG[field].pinned.some((option) => option.value === value)

/** How many fields have something ticked, shown on the Filter button. */
export const countActiveFields = ({ fields, selected }: FilterState) =>
  fields.filter((field) => (selected[field]?.length ?? 0) > 0).length

/**
 * Turns what's ticked into a JQL filter, e.g.
 * assignee IN (currentUser(), EMPTY) AND status IN ("To Do").
 * choices in one field are OR'd, fields are AND'd. '' when nothing is ticked.
 * no project clause, the backend adds that
 */
export const buildFilterJql = ({ fields, selected }: FilterState): string =>
  fields
    .flatMap((field) => {
      const options = selected[field] ?? []
      if (options.length === 0) return []

      const values = options.map(({ value }) =>
        isPinned(field, value) ? value : quote(value),
      )
      return [`${field} IN (${values.join(', ')})`]
    })
    .join(' AND ')
