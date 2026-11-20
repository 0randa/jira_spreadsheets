// Local filter definitions: turn selected options into JQL clauses
import { DEFAULT_FIELDS, FIELD_CONFIG } from './fields'
import type { FilterField, FilterOption, FilterState, Metric } from './types'

/**
 * Wraps a value in double quotes for JQL, escaping backslashes and quotes inside it.
 *
 * @param value the text to quote
 * @returns the quoted text
 */
const quote = (value: string) =>
  `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

/**
 * Whether a value is one of a field's pinned choices, which go in the JQL unquoted.
 *
 * @param field the filter field
 * @param value the option's value
 * @returns true when it's pinned
 */
const isPinned = (field: FilterField, value: string) =>
  FIELD_CONFIG[field].pinned.some((option) => option.value === value)

/**
 * Turns what's ticked into a JQL filter, e.g.
 * assignee IN (currentUser(), EMPTY) AND status IN ("To Do").
 * choices in one field are OR'd, fields are AND'd. '' when nothing is ticked.
 * no project clause, the backend adds that
 *
 * @param filter the filter state, its fields and what's ticked in each
 * @returns the JQL text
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

/**
 * The reverse of buildFilterJql: reads a JQL string back into a FilterState so
 * a cell's filters can be ticked again. null when the JQL isn't in the shape
 * buildFilterJql makes.
 *
 * @param jql the JQL to read
 * @param metric the metric to put in the result
 * @returns the filter state, or null when the JQL isn't in that shape
 */
export const parseFilterJql = (
  jql: string,
  metric: Metric | null = null,
): FilterState | null => {
  const fields: FilterField[] = [...DEFAULT_FIELDS]
  const selected: FilterState['selected'] = {}
  let index = 0
  const skipSpace = () => { while (jql[index] === ' ') index++ }
  const take = (text: string) => {
    if (!jql.startsWith(text, index)) return false
    index += text.length
    return true
  }
  const readValue = (field: FilterField): FilterOption | null => {
    if (jql[index] === '"') {
      let value = ''
      index++
      while (index < jql.length && jql[index] !== '"') {
        if (jql[index] === '\\') index++
        value += jql[index++] ?? ''
      }
      if (!take('"')) return null
      return { value, label: value }
    }
    const pin = FIELD_CONFIG[field].pinned.find((option) => take(option.value))
    return pin ? { ...pin } : null
  }

  skipSpace()
  if (index === jql.length) return { fields, selected, metric }
  do {
    skipSpace()
    const field = (Object.keys(FIELD_CONFIG) as FilterField[])
      .find((name) => take(`${name} IN (`))
    if (!field || selected[field]) return null
    const options: FilterOption[] = []
    do {
      skipSpace()
      const option = readValue(field)
      if (!option) return null
      options.push(option)
      skipSpace()
    } while (take(','))
    if (!take(')')) return null
    selected[field] = options
    if (!fields.includes(field)) fields.push(field)
    skipSpace()
  } while (take('AND '))

  return index === jql.length ? { fields, selected, metric } : null
}
