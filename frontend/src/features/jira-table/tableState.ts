import { useSyncExternalStore } from 'react'
import type { CustomColumn, EditorMode, FromJiraConfig, FromJiraRow, GetSheetResponse, RefreshSheetResponse, RowInput } from '../../../../shared/api'
import { addCustomColumn, deleteCustomColumn, renameCustomColumn, saveRowInputs, setFromJiraFilter } from '@/api/jiraSheets'
import { getSheet } from '@/api/sheets'
import { refreshSheet } from '@/api/sync'
import { SAVED_STATUS } from '@/features/grid/saveQueue'
import type { SaveStatus } from '@/features/grid/saveQueue'
import { createRowInputQueue } from '@/features/capacity/capacityQueue'
import { errorMessage, noSubscription } from '@/utils'
import { nextColumnName, rowsToData, uniqueColumnName } from './table'

/** Everything the From Jira table shows right now, as one snapshot. */
export type TableSnapshot = {
  rows: FromJiraRow[]
  customColumns: CustomColumn[]
  // Handsontable edits this array in place; it's only rebuilt when rows or columns change
  data: string[][]
  jql: string
  editorMode: EditorMode
  saveStatus: SaveStatus
  busy: '' | 'filter' | 'refresh' | 'column'
  message: string
}

/** The backend's wording when a filter change would clear custom values. */
export const CONFIRM_NEEDED = 'Confirm filter replacement'

/**
 * Reads a getSheet response into the table's rows, columns, text and filter.
 *
 * @param response the sheet response
 * @returns the rows, custom columns, text grid, JQL and editor mode
 */
const fromResponse = (response: GetSheetResponse) => {
  const config = (response.config ?? {}) as FromJiraConfig
  const rows = (response.rows ?? []) as FromJiraRow[]
  const customColumns = config.customColumns ?? []
  return { rows, customColumns, data: rowsToData(rows, customColumns), jql: config.jql ?? '', editorMode: config.editorMode ?? 'basic' }
}

/**
 * One From Jira sheet's rows, custom-value saves and Jira operations. Lives with the session, not the grid.
 *
 * @param sheetId the From Jira sheet
 * @param response its first getSheet response
 * @param onRefreshed gets the response of each Jira refresh that finished, e.g. for its sync times
 * @returns the table state
 */
export function createTableState(sheetId: string, response: GetSheetResponse, onRefreshed?: (response: RefreshSheetResponse) => void) {
  let state: TableSnapshot = { ...fromResponse(response), saveStatus: SAVED_STATUS, busy: '', message: '' }
  let alive = true
  // bumped on every local edit, so a reload started before it can't overwrite it
  let revision = 0
  let loadTicket = 0
  let isEditing = () => false
  const listeners = new Set<() => void>()
  const update = (patch: Partial<TableSnapshot>) => {
    if (!alive) return
    state = { ...state, ...patch }
    listeners.forEach(listener => listener())
  }

  // the same queue as Sprint Capacity: one batch at a time, edits made meanwhile
  // merge into the next, and a busy sheet or dropped connection retries by itself
  const queue = createRowInputQueue(inputs => saveRowInputs({ sheetId, inputs }))
  queue.onChange(saveStatus => update({ saveStatus }))

  const reload = async (fromRemote = false) => {
    const ticket = ++loadTicket
    const seen = revision
    const response = await getSheet(sheetId)
    // a newer load won, or someone typed since this one started
    if (!alive || ticket !== loadTicket) return
    if (fromRemote && (seen !== revision || queue.unsaved().length > 0 || isEditing())) return
    update(fromResponse(response))
  }
  // one Jira or column operation at a time; saves finish first so nothing is lost.
  // a failure is kept in message for the header, so only setFilter's callers need the throw
  const run = async (busy: TableSnapshot['busy'], operation: () => Promise<void>) => {
    if (!alive || state.busy) return
    update({ busy, message: '' })
    try {
      await queue.whenSaved()
      await operation()
      update({ busy: '' })
    } catch (error) {
      // filter errors show in the filter panel, not the header
      if (busy === 'filter') update({ busy: '' })
      else update({ busy: '', message: errorMessage(error) })
      throw error
    }
  }

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    attach: (editing: () => boolean) => { isEditing = editing; return () => { isEditing = () => false } },
    /** Records the user's custom-value edits (Handsontable already shows them) and saves them. */
    edit(inputs: RowInput[]) {
      if (!alive || inputs.length === 0) return
      revision++
      const rows = new Map(state.rows.map(row => [row.rowKey, row]))
      for (const input of inputs) {
        const row = rows.get(input.rowKey)
        if (row) row.inputs = { ...row.inputs, [input.columnKey]: input.value ?? null }
      }
      queue.enqueue(inputs)
    },
    /** Shows the toolbar's format changes on their cells straight away and saves them. */
    format(inputs: RowInput[]) {
      if (!alive || inputs.length === 0) return
      revision++
      // new row objects, so the grid repaints; the shown values don't change
      const rows = state.rows.map(row => {
        const mine = inputs.filter(input => input.rowKey === row.rowKey)
        if (mine.length === 0) return row
        const formats = { ...row.formats }
        for (const input of mine) formats[input.columnKey] = { ...formats[input.columnKey], ...input.format }
        return { ...row, formats }
      })
      update({ rows })
      queue.enqueue(inputs)
    },
    whenSaved: queue.whenSaved,
    retry: queue.retry,
    /** Saves a new sheet filter. Throws so the filter dialog can show why, e.g. invalid JQL or CONFIRM_NEEDED. */
    setFilter: (jql: string, editorMode: EditorMode, confirmed = false) => run('filter', async () => {
      await setFromJiraFilter({ sheetId, jql, editorMode, confirmed })
      await reload()
    }),
    refresh: () => run('refresh', async () => {
      const refreshed = await refreshSheet(sheetId)
      onRefreshed?.(refreshed)
      await reload()
    }).catch(() => {}),
    /** Inserts count new columns at position among the custom columns. Reloads even if one fails; never throws. */
    insertColumns: (count: number, position: number) => run('column', async () => {
      try {
        let columns = state.customColumns
        for (let i = 0; i < count; i++) {
          columns = (await addCustomColumn({
            sheetId,
            name: nextColumnName(columns),
            index: position + i,
          })).customColumns
        }
      } finally {
        await reload()
      }
    }).catch(() => { /* run put the message in the header */ }),
    /**
     * Renames custom columns from their name-row cells. A blank name is skipped; a failure
     * or a busy sheet puts the saved names back, so a cell never shows a name that wasn't saved.
     * never throws; a failure shows in the header
     */
    renameColumns: async (renames: { columnKey: string; name: string }[]) => {
      if (!alive || renames.length === 0) return
      const named = renames.filter(rename => rename.name.trim())
      if (state.busy || named.length === 0) { update({ data: rowsToData(state.rows, state.customColumns) }); return }
      await run('column', async () => {
        try {
          let columns = state.customColumns
          for (const { columnKey, name } of named) {
            columns = (await renameCustomColumn({ sheetId, columnKey, name: uniqueColumnName(name, columns, columnKey) })).customColumns
          }
        } finally {
          await reload()
        }
      }).catch(() => { /* run put the message in the header */ })
    },
    /** Deletes these custom columns and their values. Reloads even if one fails; never throws. */
    deleteColumns: (columnKeys: string[]) => run('column', async () => {
      try {
        for (const columnKey of columnKeys) await deleteCustomColumn({ sheetId, columnKey })
      } finally {
        await reload()
      }
    }).catch(() => { /* run put the message in the header */ }),
    /** Another viewer changed this sheet. Reload unless that would drop something typed here. */
    remote: () => reload(true).catch(() => { /* the next event or a manual refresh catches up */ }),
    dispose() { alive = false; queue.dispose(); listeners.clear() },
  }
}

/** What createTableState gives back. */
export type TableState = ReturnType<typeof createTableState>

/** The snapshot to give when there is no table. */
const empty = () => null

/**
 * The active table's snapshot for React, or null on a blank-grid sheet.
 *
 * @param table the table state, null when the sheet isn't a From Jira sheet
 * @returns the latest snapshot, which re-renders the component when it changes
 */
export const useTable = (table: TableState | null) =>
  useSyncExternalStore(table?.subscribe ?? noSubscription, table?.getSnapshot ?? empty)
