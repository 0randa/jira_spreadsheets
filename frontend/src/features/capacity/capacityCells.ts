// What each Sprint Capacity cell shows, worked out from the capacity data.
// No Handsontable import here, so tests can load it directly.
import type { CustomColumn, GetSheetResponse, SprintCapacityRow } from '../../../../shared/api'
import type { CellPosition } from '@/features/grid/types'

/** The input key Available (hrs) is saved under. */
export const AVAILABLE = 'available_hours'

/** How many built-in columns come before the custom ones. */
export const FIXED = 5

/** The built-in column names, in the order they show. */
export const BUILT_IN = [
  'Assignee',
  'Available (hrs)',
  'Allocated (hrs)',
  'Remaining (hrs)',
  'Utilisation',
]

/**
 * Hours rounded to 2 decimal places, as text.
 *
 * @param n the hours
 * @returns e.g. "7.5"
 */
const hours = (n: number) => String(Math.round(n * 100) / 100)

/**
 * The hover text on a person's Allocated (hrs) cell when some estimates are missing.
 * it names the person and counts their issues, so it's clearly about them
 * and not the whole sprint
 *
 * @param jiraValues the person's name, hours and issue counts from Jira
 * @returns the message, or '' when all their issues are estimated
 */
export const missingEstimateHint = ({
  name, allocatedHours, hasMissingEstimates, issueCount, missingEstimateCount,
}: SprintCapacityRow['jiraValues']) => {
  if (!hasMissingEstimates) return ''

  const howToFix = 'Add estimates in Jira to include them.'

  // rows saved before the counts existed only know something is missing
  if (issueCount === undefined || missingEstimateCount === undefined) {
    if (allocatedHours === 0) {
      return `${name}'s issues in this sprint have no Original Estimate, so their hours can't be worked out. ${howToFix}`
    }
    return `Some of ${name}'s issues in this sprint have no Original Estimate, `
      + `so ${hours(allocatedHours)} hrs only counts the estimated ones. Refresh Jira data to see how many.`
  }

  // nothing is estimated, so there are no hours to show
  if (missingEstimateCount === issueCount) {
    if (issueCount === 1) {
      return `${name}'s only issue in this sprint has no Original Estimate, so their hours can't be worked out. ${howToFix}`
    }
    return `None of ${name}'s ${issueCount} issues in this sprint have an Original Estimate, `
      + `so their hours can't be worked out. ${howToFix}`
  }

  const verb = missingEstimateCount === 1 ? 'has' : 'have'
  const estimatedCount = issueCount - missingEstimateCount
  return `${missingEstimateCount} of ${name}'s ${issueCount} issues in this sprint ${verb} no Original Estimate, `
    + `so ${hours(allocatedHours)} hrs only counts the other ${estimatedCount}. ${howToFix}`
}

/**
 * The Remaining and Utilisation cells for one person.
 * both stay blank until Available (hrs) is filled in
 *
 * @param jiraValues the person's allocated hours and estimate warning
 * @param available their Available (hrs), null when blank
 * @returns [remaining, utilisation] as text
 */
export const derived = (
  { allocatedHours, hasMissingEstimates }: SprintCapacityRow['jiraValues'],
  available: number | null,
): [string, string] => {
  if (available === null || (hasMissingEstimates && allocatedHours === 0)) {
    return ['', '']
  }

  return [
    hours(available - allocatedHours),
    available > 0
      ? `${((allocatedHours / available) * 100).toFixed(1)}%`
      : '—',
  ]
}

/**
 * One person's grid row: the built-in columns, then each custom column.
 *
 * @param row the person's capacity row
 * @param customColumns the custom columns, in order
 * @returns the row's cell values
 */
export const rowValues = (
  row: SprintCapacityRow,
  customColumns: { id: string }[],
) => {
  const { name, allocatedHours, hasMissingEstimates } = row.jiraValues
  const raw = row.inputs[AVAILABLE]
  const available = typeof raw === 'number' ? raw : null

  const allocated = !hasMissingEstimates
    ? hours(allocatedHours)
    : allocatedHours === 0
      ? '⚠ No estimate'
      : `${hours(allocatedHours)} ⚠`

  return [
    name,
    available,
    allocated,
    ...derived(row.jiraValues, available),
    ...customColumns.map(column => row.inputs[column.id] ?? ''),
  ]
}

/**
 * What the formula bar shows for a Sprint Capacity cell.
 * row 1 names the columns, and only custom names can change.
 * below it, people type Available (hrs) and custom columns; the rest come from Jira
 *
 * @param rows the people, grid row 2 onwards
 * @param customColumns the custom columns, in order
 * @param position the selected cell
 * @returns its text, and whether the bar can edit it
 */
export const formulaBarCell = (
  rows: SprintCapacityRow[],
  customColumns: CustomColumn[],
  { rowIdx, colIdx }: CellPosition,
) => {
  let values: unknown[] = []
  let isReadOnly = colIdx < FIXED

  if (rowIdx === 0) {
    values = [...BUILT_IN, ...customColumns.map(column => column.name)]
  } else {
    const row = rows[rowIdx - 1]
    if (row) {
      values = rowValues(row, customColumns)
      if (colIdx === 1) isReadOnly = false
    } else {
      // a remembered cell below the last person has nothing to edit
      isReadOnly = true
    }
  }

  const value = values[colIdx]
  let text = ''
  if (value !== null && value !== undefined) text = String(value)
  return { text, isReadOnly }
}

/**
 * The sprint a capacity sheet plans, for the label in the header.
 * sheets made before the name was saved only have the sprint's id
 *
 * @param config the sheet's config from getSheet
 * @returns the sprint's name, or its id when there's no name, or '' for other sheets
 */
export const sprintLabel = (config: GetSheetResponse['config']) => {
  if (!config || !('sprintId' in config)) return ''
  if (config.sprintName) return config.sprintName
  return `Sprint ID ${config.sprintId}`
}
