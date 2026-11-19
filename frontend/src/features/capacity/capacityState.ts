import type { CustomColumn, GetSheetResponse, RowInput, RowInputFormat, SprintCapacityRow } from '../../../../shared/api'
import { addCustomColumn, deleteCustomColumn, renameCustomColumn, saveRowInputs } from '@/api/jiraSheets'
import { createRowInputQueue } from './capacityQueue'

// must match UNASSIGNED_ROW_KEY in src/services/sprint.ts
const UNASSIGNED_ROW_KEY = 'unassigned'

export type UnassignedWork = { tickets: number; hours: number; missing: number }

export type CapacitySnapshot = {
  rows: SprintCapacityRow[]
  unassigned: UnassignedWork | null
  customColumns: CustomColumn[]
  version: number // bumped only when the table must be rebuilt, never on local edits
  notice: string
}

// the backend sends unassigned work as one reserved row. It isn't a person, so it never reaches the table
const splitRows = (all: SprintCapacityRow[]) => {
  const reserved = all.find(row => row.rowKey === UNASSIGNED_ROW_KEY)
  const unassigned: UnassignedWork | null = reserved
    ? {
        tickets: reserved.jiraValues.issueCount ?? 0,
        hours: reserved.jiraValues.allocatedHours,
        missing: reserved.jiraValues.missingEstimateCount ?? 0,
      }
    : null
  return { rows: all.filter(row => row.rowKey !== UNASSIGNED_ROW_KEY), unassigned }
}

const sameUnassigned = (a: UnassignedWork | null, b: UnassignedWork | null) =>
  a?.tickets === b?.tickets && a?.hours === b?.hours && a?.missing === b?.missing

// non-default parts only, same shape and key order the server returns
const pruneFormat = (format: RowInputFormat): RowInputFormat => {
  const next: RowInputFormat = {}
  if (format.isBold) next.isBold = true
  if (format.isItalic) next.isItalic = true
  if (format.isStrikethrough) next.isStrikethrough = true
  if (format.fontFamily) next.fontFamily = format.fontFamily
  if (format.fontSize) next.fontSize = format.fontSize
  if (format.fontColor) next.fontColor = format.fontColor
  if (format.fillColor) next.fillColor = format.fillColor
  if (format.hAlign) next.hAlign = format.hAlign
  if (format.borders && Object.keys(format.borders).length > 0) next.borders = format.borders
  return next
}

const formatEntries = (row: SprintCapacityRow) =>
  Object.entries(row.formats ?? {})
    .map(([key, format]) => [key, pruneFormat(format)] as const)
    .filter(([, format]) => Object.keys(format).length > 0)
    .sort(([a], [b]) => a.localeCompare(b))

const fingerprint = (rows: SprintCapacityRow[], columns: CustomColumn[]) => JSON.stringify([
  rows.map(row => [
    row.rowKey,
    row.jiraValues,
    Object.entries(row.inputs).filter(([, value]) => value !== null).sort(([a], [b]) => a.localeCompare(b)),
    formatEntries(row),
  ]),
  columns,
])

// oldest first, later inputs win
const withInputs = (row: SprintCapacityRow, inputs: RowInput[]): SprintCapacityRow => {
  const mine = inputs.filter(input => input.rowKey === row.rowKey)
  if (!mine.length) return row
  const values = { ...row.inputs }
  const formats = { ...row.formats }
  for (const { columnKey, value, format } of mine) {
    if (value === null) delete values[columnKey]
    else if (value !== undefined) values[columnKey] = value
    if (format) {
      const merged = pruneFormat({ ...formats[columnKey], ...format })
      if (Object.keys(merged).length) formats[columnKey] = merged
      else delete formats[columnKey]
    }
  }
  return { ...row, inputs: values, formats }
}

/** How often a server reply held back by an open editor is tried again. */
const HELD_RETRY_MS = 500

const failureMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback

export function createCapacityState(sheetId: string, response: GetSheetResponse) {
  const queue = createRowInputQueue(inputs => saveRowInputs({ sheetId, inputs }))
  const initial = splitRows((response.rows ?? []) as SprintCapacityRow[])
  let snapshot: CapacitySnapshot = {
    rows: initial.rows,
    unassigned: initial.unassigned,
    customColumns: response.config?.customColumns ?? [],
    version: 0,
    notice: '',
  }
  let noticeTimer: ReturnType<typeof setTimeout> | undefined
  // the grid tells us when its cell editor is open
  let isEditing = () => false
  // a server reply that arrived mid-edit, tried again once the editor closes
  let heldTimer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach(listener => listener())
  const state = {
    queue,
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    attach: (editing: () => boolean) => { isEditing = editing; return () => { isEditing = () => false } },
    setInputs(inputs: RowInput[]) {
      if (!inputs.length) return
      snapshot = { ...snapshot, rows: snapshot.rows.map(row => withInputs(row, inputs)) }
      emit()
      queue.enqueue(inputs)
    },
    applyServer(next: GetSheetResponse) {
      // rows could shift under the open editor and save the hours to someone else.
      // handsontable has no "editor closed" hook, so check again shortly
      clearTimeout(heldTimer)
      if (isEditing()) {
        heldTimer = setTimeout(() => state.applyServer(next), HELD_RETRY_MS)
        return
      }
      const customColumns = next.config?.customColumns ?? []
      // keep edits the server hasn't confirmed yet, so a refresh can't revert them on screen
      const unsaved = queue.unsaved()
      const split = splitRows((next.rows ?? []) as SprintCapacityRow[])
      const rows = split.rows.map(row => withInputs(row, unsaved))
      if (fingerprint(rows, customColumns) === fingerprint(snapshot.rows, snapshot.customColumns)) {
        // the table is unchanged, but the unassigned note may not be
        if (!sameUnassigned(split.unassigned, snapshot.unassigned)) {
          snapshot = { ...snapshot, unassigned: split.unassigned }
          emit()
        }
        return
      }
      snapshot = { ...snapshot, rows, customColumns, unassigned: split.unassigned, version: snapshot.version + 1 }
      queue.prune(new Set(rows.map(row => row.rowKey))) // drop queued edits for removed assignees
      emit()
    },
    // each returns an error message, or null when it worked
    async insertColumn(name: string, index: number): Promise<string | null> {
      try {
        const { customColumns } = await addCustomColumn({ sheetId, name, index })
        snapshot = { ...snapshot, customColumns, version: snapshot.version + 1 }
        emit()
        return null
      } catch (error) {
        return failureMessage(error, 'Could not add the column.')
      }
    },
    async renameColumn(columnKey: string, name: string): Promise<string | null> {
      try {
        const { customColumns } = await renameCustomColumn({ sheetId, columnKey, name })
        snapshot = { ...snapshot, customColumns } // headers only, so the table keeps its selection
        emit()
        return null
      } catch (error) {
        return failureMessage(error, 'Could not rename the column.')
      }
    },
    async deleteColumns(columnKeys: string[]): Promise<string | null> {
      for (const key of columnKeys) {
        try {
          const { customColumns } = await deleteCustomColumn({ sheetId, columnKey: key })
          queue.dropColumn(key)
          const rows = snapshot.rows.map(row => {
            const inputs = { ...row.inputs }
            const formats = { ...row.formats }
            delete inputs[key]
            delete formats[key]
            return { ...row, inputs, formats }
          })
          snapshot = { ...snapshot, rows, customColumns, version: snapshot.version + 1 }
          emit()
        } catch (error) {
          return failureMessage(error, 'Could not delete the column.')
        }
      }
      return null
    },
    setNotice(text: string) {
      clearTimeout(noticeTimer)
      snapshot = { ...snapshot, notice: text }
      emit()
      if (text) noticeTimer = setTimeout(() => { snapshot = { ...snapshot, notice: '' }; emit() }, 5000)
    },
    dispose() { clearTimeout(noticeTimer); clearTimeout(heldTimer); queue.dispose(); listeners.clear() },
  }
  return state
}
export type CapacityState = ReturnType<typeof createCapacityState>