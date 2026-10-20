// Local filter definitions: turn selected options into JQL clauses
import { FIELD_CONFIG } from './fields'
import type { FilterField, FilterState } from './types'

const quote = (value: string) =>
  `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

const isPinned = (field: FilterField, value: string) =>
  FIELD_CONFIG[field].pinned.some((option) => option.value === value)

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
