// What each Sprint Capacity cell shows, worked out from the capacity data.
// No Handsontable import here, so tests can load it directly.
import type {
  CustomColumn,
  GetSheetResponse,
  RowInput,
  RowInputFormat,
  SprintCapacityRow,
} from '../../../../shared/api'
import type { CellPosition } from '@/features/grid/types'
import { isFormula, layoutOf, toSavedFormula, toShownFormula, type Layout } from '@/features/grid/savedFormulas'

/** The input key Available (hrs) is saved under. */
export const AVAILABLE = 'available_hours'

/** How many built-in columns come before the custom ones. */
export const FIXED = 5

/** Grid column of Assignee. */
export const ASSIGNEE_COL = 0

/** Grid column of Available (hrs), the only built-in column people type in. */
export const AVAILABLE_COL = 1

/** Grid column of Allocated (hrs). */
export const ALLOCATED_COL = 2

/** Grid column of Remaining (hrs). */
export const REMAINING_COL = 3

/** Grid column of Utilisation. */
export const UTILISATION_COL = 4

/** A cell the grid fills in itself: [grid row, grid column, text]. */
export type CellUpdate = [number, number, string]

/** The built-in column names, in the order they show. */
export const BUILT_IN = [
  'Assignee',
  'Available (hrs)',
  'Allocated (hrs)',
  'Remaining (hrs)',
  'Utilisation',
]

/** The keys saved formula refs use for the built-in columns, in order. */
const BUILT_IN_KEYS = ['capacity:assignee', AVAILABLE, 'capacity:allocated', 'capacity:remaining', 'capacity:utilisation']

/**
 * Where every column and person sits right now, for saving formula refs by
 * person and column, so they follow their cell when a refresh reorders people.
 *
 * @param rows the people, grid row 2 onwards
 * @param customColumns the custom columns, in order
 * @returns the layout saved formula refs are matched against
 */
export const capacityLayout = (rows: SprintCapacityRow[], customColumns: { id: string }[]) => layoutOf(
  [...BUILT_IN_KEYS, ...customColumns.map(column => column.id)],
  // grid row 1 names the columns
  ['header', ...rows.map(row => row.rowKey)],
)

/**
 * Hours rounded to 2 decimal places, as text.
 *
 * @param n the hours
 * @returns e.g. "7.5"
 */
export const hours = (n: number) => String(Math.round(n * 100) / 100)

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
 * saved formulas are shown with A1 refs for where things sit now
 *
 * @param row the person's capacity row
 * @param customColumns the custom columns, in order
 * @param layout where every column and person sits now
 * @returns the row's cell values
 */
export const rowValues = (
  row: SprintCapacityRow,
  customColumns: { id: string }[],
  layout: Layout,
) => {
  const { name, allocatedHours, hasMissingEstimates } = row.jiraValues
  const raw = row.inputs[AVAILABLE]
  const available = typeof raw === 'number' ? raw : null

  let allocated: string
  if (!hasMissingEstimates) {
    allocated = hours(allocatedHours)
  } else if (allocatedHours === 0) {
    allocated = '⚠ No estimate'
  } else {
    allocated = `${hours(allocatedHours)} ⚠`
  }

  return [
    name,
    available,
    allocated,
    ...derived(row.jiraValues, available),
    ...customColumns.map(column => {
      const value = row.inputs[column.id]
      if (isFormula(value)) return toShownFormula(value, layout)
      return value ?? ''
    }),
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
      values = rowValues(row, customColumns, capacityLayout(rows, customColumns))
      if (colIdx === AVAILABLE_COL) isReadOnly = false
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

/**
 * The saved key behind a grid column, for the columns people can type in.
 * only Available (hrs) and custom columns are editable, so only they have one
 *
 * @param customColumns the custom columns, in order
 * @param colIdx the grid column
 * @returns the input key, or null for Jira-only columns
 */
export const columnKeyAt = (customColumns: CustomColumn[], colIdx: number) => {
  if (colIdx === AVAILABLE_COL) return AVAILABLE
  if (colIdx < FIXED) return null
  return customColumns[colIdx - FIXED]?.id ?? null
}

/**
 * The saved formatting of a cell.
 * grid row 0 names the columns, so it never has any
 *
 * @param rows the people, grid row 1 onwards
 * @param customColumns the custom columns, in order
 * @param rowIdx the grid row
 * @param colIdx the grid column
 * @returns the cell's format, or undefined when it has none
 */
export const formatAt = (
  rows: SprintCapacityRow[],
  customColumns: CustomColumn[],
  rowIdx: number,
  colIdx: number,
): RowInputFormat | undefined => {
  if (rowIdx < 1) return undefined

  const key = columnKeyAt(customColumns, colIdx)
  if (!key) return undefined

  return rows[rowIdx - 1]?.formats?.[key]
}

/**
 * Whether a value is allowed in Available (hrs).
 * blank is fine (it clears the cell), otherwise it must be a number 0 or more
 *
 * @param value what was typed or pasted
 * @returns true when it can be saved
 */
export const isValidAvailableHours = (value: unknown) => {
  if (value === null || value === '') return true
  const number = Number(value)
  return Number.isFinite(number) && number >= 0
}

/**
 * What saving a typed Available (hrs) value means for the row.
 * the Remaining and Utilisation cells change with it, so they come back too
 *
 * @param row the person's capacity row
 * @param rowIdx the person's grid row
 * @param typed the new cell value
 * @returns the input to save and the cells to fill in, or null when it isn't a number
 */
export const availableHoursInput = (
  row: SprintCapacityRow,
  rowIdx: number,
  typed: unknown,
): { input: RowInput; updates: CellUpdate[] } | null => {
  let value: number | null = null
  if (typed !== null && typed !== '') value = Number(typed)

  if (value !== null && !Number.isFinite(value)) return null

  const [remaining, utilisation] = derived(row.jiraValues, value)

  return {
    input: { rowKey: row.rowKey, columnKey: AVAILABLE, value },
    updates: [
      [rowIdx, REMAINING_COL, remaining],
      [rowIdx, UTILISATION_COL, utilisation],
    ],
  }
}

/**
 * What a name typed into a custom column's header turns into.
 * blank names and names already used (any case) put the old name back.
 * spaces round the name are trimmed off
 *
 * @param customColumns the custom columns, in order
 * @param column the column being renamed
 * @param typed the new header value
 * @returns the text the header should show instead (null if it's fine as typed),
 * and the name to save (null when nothing changes)
 */
export const headerRename = (
  customColumns: CustomColumn[],
  column: CustomColumn,
  typed: unknown,
): { shownName: string | null; newName: string | null } => {
  const name = String(typed ?? '').trim()

  // names other columns already have, ignoring case
  const takenNames = new Set<string>()
  for (const builtInName of BUILT_IN) takenNames.add(builtInName.toLowerCase())
  for (const other of customColumns) {
    if (other.id !== column.id) takenNames.add(other.name.toLowerCase())
  }

  if (!name || takenNames.has(name.toLowerCase())) {
    return { shownName: column.name, newName: null }
  }

  let shownName: string | null = null
  if (name !== String(typed)) shownName = name

  let newName: string | null = null
  if (name !== column.name) newName = name

  return { shownName, newName }
}

/**
 * The input to save when someone types in a custom column.
 * blank clears the saved value, and a formula's refs are saved by person and column
 *
 * @param row the person's capacity row
 * @param column the custom column
 * @param typed the new cell value
 * @param layout where every column and person sits now
 * @returns the input to save
 */
export const customColumnInput = (
  row: SprintCapacityRow,
  column: CustomColumn,
  typed: unknown,
  layout: Layout,
): RowInput => {
  let value: string | null = null
  if (isFormula(typed)) {
    value = toSavedFormula(typed, layout)
  } else if (typed !== null && typed !== '') {
    value = String(typed)
  }
  return { rowKey: row.rowKey, columnKey: column.id, value }
}

/**
 * The ticket counts for the sprint summary line.
 *
 * @param rows one row per person
 * @param unassignedTickets how many sprint tickets nobody has
 * @returns tickets assigned to people, all tickets, and whether every row has a count
 */
export const summariseTickets = (rows: SprintCapacityRow[], unassignedTickets: number) => {
  let assignedTickets = 0
  // false until a sheet saved before counts existed has refreshed once
  let countsKnown = true
  for (const row of rows) {
    if (typeof row.jiraValues.issueCount === 'number') {
      assignedTickets += row.jiraValues.issueCount
    } else {
      countsKnown = false
    }
  }
  return { assignedTickets, countsKnown, totalTickets: assignedTickets + unassignedTickets }
}
