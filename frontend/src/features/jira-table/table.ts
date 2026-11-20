// Turns From Jira rows into what Handsontable shows, and edits back into row inputs.
// No Handsontable or bridge import here, so tests can load it directly.
import type { CellChange, ChangeSource } from 'handsontable'
import type { CustomColumn, FromJiraRow, RowInput } from '../../../../shared/api'
import { USER_SOURCES } from '@/features/grid/grid'
import { isFormula, layoutOf, toSavedFormula, toShownFormula } from '@/features/grid/savedFormulas'
import type { CellPosition } from '@/features/grid/types'

/** The read-only Jira values on one row. */
type JiraValues = FromJiraRow['jiraValues']

/** The read-only Jira fields, in the order they show. */
export const JIRA_COLUMNS: { field: keyof JiraValues; title: string }[] = [
  { field: 'key', title: 'Key' },
  { field: 'summary', title: 'Summary' },
  { field: 'status', title: 'Status' },
  { field: 'assignee', title: 'Assignee' },
  { field: 'issueType', title: 'Type' },
  { field: 'priority', title: 'Priority' },
]

/** Row 0 shows the column names; issues start on row 1 (A2 in a formula). */
const NAME_ROW_KEY = 'header'

/**
 * The names row: the Jira column titles, then each custom column's name.
 *
 * @param customColumns the table's custom columns, left to right
 * @returns the column names
 */
export const columnHeaders = (customColumns: CustomColumn[]) =>
  [...JIRA_COLUMNS.map(column => column.title), ...customColumns.map(column => column.name)]

/**
 * Works out where every column and row sits right now.
 *
 * @param rows the issue rows, in display order
 * @param customColumns the table's custom columns, left to right
 * @returns the layout saved formula refs are matched against
 */
const tableLayout = (rows: FromJiraRow[], customColumns: CustomColumn[]) => layoutOf(
  [...JIRA_COLUMNS.map(({ field }) => `jira:${field}`), ...customColumns.map(column => column.id)],
  [NAME_ROW_KEY, ...rows.map(row => row.rowKey)],
)

/**
 * Row 0 names the columns; then one row per issue: the Jira fields, then each custom value.
 * saved formulas are shown with A1 refs for where things sit now
 *
 * @param rows the issue rows, in display order
 * @param customColumns the table's custom columns, left to right
 * @returns the text grid Handsontable shows
 */
export const rowsToData = (rows: FromJiraRow[], customColumns: CustomColumn[]): string[][] => {
  const layout = tableLayout(rows, customColumns)
  return [columnHeaders(customColumns), ...rows.map(row => [
    ...JIRA_COLUMNS.map(({ field }) => String(row.jiraValues[field] ?? '')),
    ...customColumns.map(column => {
      const value = row.inputs[column.id]
      return isFormula(value) ? toShownFormula(value, layout) : String(value ?? '')
    }),
  ])]
}

/**
 * The first free "Column1", "Column2"… name, like a new column in an Excel table.
 *
 * @param customColumns the table's custom columns
 * @returns a name no custom column has
 */
export const nextColumnName = (customColumns: CustomColumn[]) => {
  const taken = new Set(customColumns.map(column => column.name))
  let n = 1
  while (taken.has(`Column${n}`)) n++
  return `Column${n}`
}

/**
 * The name a rename saves: trimmed, and like Excel a name another column already
 * has (any case) gets the next free number, e.g. Notes → Notes2
 *
 * @param name the name that was typed
 * @param customColumns the table's custom columns
 * @param columnKey the column being renamed, so its own name doesn't clash
 * @returns the name to save
 */
export const uniqueColumnName = (name: string, customColumns: CustomColumn[], columnKey: string) => {
  const taken = new Set([...JIRA_COLUMNS.map(column => column.title), ...customColumns
    .filter(column => column.id !== columnKey).map(column => column.name)].map(item => item.toLowerCase()))
  const base = name.trim()
  if (!taken.has(base.toLowerCase())) return base
  let n = 2
  while (taken.has(`${base}${n}`.toLowerCase())) n++
  return `${base}${n}`
}

/**
 * User edits to the name row: the custom columns to rename, and what to.
 *
 * @param changes the batch from Handsontable, null when there is none
 * @param source what caused the change
 * @param customColumns the table's custom columns
 * @returns each column's key and new name, empty for programmatic writes
 */
export const changesToRenames = (
  changes: CellChange[] | null,
  source: ChangeSource | string,
  customColumns: CustomColumn[],
) => {
  if (!changes || !USER_SOURCES.has(source)) return []
  const renames: { columnKey: string; name: string }[] = []
  for (const [rowIdx, prop, oldValue, newValue] of changes) {
    // only edits to the name row can rename a column
    if (rowIdx !== 0 || typeof prop !== 'number') continue
    const column = customColumnAt(customColumns, prop)
    if (!column || String(oldValue ?? '') === String(newValue ?? '')) continue
    renames.push({ columnKey: column.id, name: String(newValue ?? '') })
  }
  return renames
}

/**
 * The custom column a display column holds, or null for a Jira column.
 *
 * @param customColumns the table's custom columns, left to right
 * @param colIdx the display column
 * @returns the custom column, or null
 */
export const customColumnAt = (customColumns: CustomColumn[], colIdx: number) =>
  customColumns[colIdx - JIRA_COLUMNS.length] ?? null

/**
 * Turns one Handsontable afterChange batch into row inputs to save.
 * rows are matched by issue, not position. The name row and Jira columns never save
 *
 * @param changes the batch from Handsontable, null when there is none
 * @param source what caused the change
 * @param rows the issue rows, in display order
 * @param customColumns the table's custom columns
 * @returns the edits to save, formulas stored by issue and column, empty for programmatic writes
 */
export const changesToRowInputs = (
  changes: CellChange[] | null,
  source: ChangeSource | string,
  rows: FromJiraRow[],
  customColumns: CustomColumn[],
): RowInput[] => {
  if (!changes || !USER_SOURCES.has(source)) return []
  const layout = tableLayout(rows, customColumns)
  const inputs: RowInput[] = []
  for (const [rowIdx, prop, oldValue, newValue] of changes) {
    const row = rows[rowIdx - 1]
    const column = typeof prop === 'number' ? customColumnAt(customColumns, prop) : null
    if (!row || !column || String(oldValue ?? '') === String(newValue ?? '')) continue
    const text = String(newValue ?? '')
    let value: string | null = text
    if (text === '') {
      value = null
    } else if (isFormula(text)) {
      value = toSavedFormula(text, layout)
    }
    inputs.push({ rowKey: row.rowKey, columnKey: column.id, value })
  }
  return inputs
}

/**
 * The saved keys behind a cell, for the cells that take formatting.
 * the name row and the Jira columns have none
 *
 * @param rows the issue rows, in display order
 * @param customColumns the table's custom columns, left to right
 * @param position the cell
 * @returns its issue row key and custom column key, or null
 */
export const rowCellAt = (rows: FromJiraRow[], customColumns: CustomColumn[], position: CellPosition) => {
  // row 0 names the columns, issues start on row 1
  const row = position.rowIdx > 0 ? rows[position.rowIdx - 1] : undefined
  const column = customColumnAt(customColumns, position.colIdx)
  if (!row || !column) return null
  return { rowKey: row.rowKey, columnKey: column.id }
}

/**
 * Whether any issue has a custom value that a filter change would clear.
 *
 * @param rows the issue rows
 * @returns true when a custom value is filled in
 */
export const hasCustomValues = (rows: FromJiraRow[]) =>
  rows.some(row => Object.values(row.inputs).some(value => value !== null && value !== ''))

/**
 * What the formula bar shows for a From Jira cell.
 * the text as typed, so a custom formula shows as =G2*2 rather than its result.
 * Jira columns are read-only there, the same as in the table
 *
 * @param data the table's cells, row 1 being the column names
 * @param position the selected cell
 * @returns its text, and whether the bar can edit it
 */
export const formulaBarCell = (data: string[][], position: CellPosition) => ({
  text: data[position.rowIdx]?.[position.colIdx] ?? '',
  isReadOnly: position.colIdx < JIRA_COLUMNS.length,
})
