// Turns From Jira rows into what Handsontable shows, and edits back into row inputs.
// No Handsontable or bridge import here, so tests can load it directly.
import type { CellChange, ChangeSource } from 'handsontable'
import type { CustomColumn, FromJiraRow, RowInput } from '../../../../shared/api'

type JiraValues = FromJiraRow['jiraValues']

// the read-only Jira fields, in the order they show
export const JIRA_COLUMNS: { field: keyof JiraValues; title: string }[] = [
  { field: 'key', title: 'Key' },
  { field: 'summary', title: 'Summary' },
  { field: 'status', title: 'Status' },
  { field: 'assignee', title: 'Assignee' },
  { field: 'issueType', title: 'Type' },
  { field: 'priority', title: 'Priority' },
]

// only edits a person made get saved, same list as the blank grid
const USER_SOURCES: ReadonlySet<string> = new Set([
  'edit', 'CopyPaste.paste', 'CopyPaste.cut', 'Autofill.fill', 'UndoRedo.undo', 'UndoRedo.redo',
])

export const columnHeaders = (customColumns: CustomColumn[]) =>
  [...JIRA_COLUMNS.map(column => column.title), ...customColumns.map(column => column.name)]

/** One display row per issue: the Jira fields, then each custom column's value. */
export const rowsToData = (rows: FromJiraRow[], customColumns: CustomColumn[]): string[][] =>
  rows.map(row => [
    ...JIRA_COLUMNS.map(({ field }) => String(row.jiraValues[field] ?? '')),
    ...customColumns.map(column => String(row.inputs[column.id] ?? '')),
  ])

/** The custom column a display column holds, or null for a Jira column. */
export const customColumnAt = (customColumns: CustomColumn[], colIdx: number) =>
  customColumns[colIdx - JIRA_COLUMNS.length] ?? null

/**
 * Turns one Handsontable afterChange batch into row inputs to save.
 * rows are matched by issue, not position. Jira columns never save
 */
export const changesToRowInputs = (
  changes: CellChange[] | null,
  source: ChangeSource | string,
  rows: FromJiraRow[],
  customColumns: CustomColumn[],
): RowInput[] => {
  if (!changes || !USER_SOURCES.has(source)) return []
  const inputs: RowInput[] = []
  for (const [rowIdx, prop, oldValue, newValue] of changes) {
    const row = rows[rowIdx]
    const column = typeof prop === 'number' ? customColumnAt(customColumns, prop) : null
    if (!row || !column || String(oldValue ?? '') === String(newValue ?? '')) continue
    const text = String(newValue ?? '')
    inputs.push({ rowKey: row.rowKey, columnKey: column.id, value: text === '' ? null : text })
  }
  return inputs
}

/** Whether any issue has a custom value that a filter change would clear. */
export const hasCustomValues = (rows: FromJiraRow[]) =>
  rows.some(row => Object.values(row.inputs).some(value => value !== null && value !== ''))
