import type { CustomColumn, GetSheetResponse, RowInput, SprintCapacityRow } from '../../../../shared/api'
import { addCustomColumn, saveRowInputs } from '@/api/capacity'
import { createRowInputQueue } from './capacityQueue'

export type CapacitySnapshot = {
  rows: SprintCapacityRow[]
  customColumns: CustomColumn[]
  version: number // bumped only when the table must be rebuilt, never on local edits
  notice: string
}

const fingerprint = (rows: SprintCapacityRow[], columns: CustomColumn[]) => JSON.stringify([
  rows.map(row => [row.rowKey, row.jiraValues, Object.entries(row.inputs).sort(([a], [b]) => a.localeCompare(b))]),
  columns,
])

export function createCapacityState(sheetId: string, response: GetSheetResponse) {
  const queue = createRowInputQueue(inputs => saveRowInputs(sheetId, inputs))
  let snapshot: CapacitySnapshot = {
    rows: (response.rows ?? []) as SprintCapacityRow[],
    customColumns: response.config?.customColumns ?? [],
    version: 0,
    notice: '',
  }
  let noticeTimer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach(listener => listener())
  return {
    queue,
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    setInputs(inputs: RowInput[]) {
      if (!inputs.length) return
      const rows = snapshot.rows.map(row => {
        const mine = inputs.filter(input => input.rowKey === row.rowKey)
        if (!mine.length) return row
        const next = { ...row.inputs }
        for (const { columnKey, value } of mine) next[columnKey] = value
        return { ...row, inputs: next }
      })
      snapshot = { ...snapshot, rows }
      emit()
      queue.enqueue(inputs)
    },
    applyServer(next: GetSheetResponse) {
      const rows = (next.rows ?? []) as SprintCapacityRow[]
      const customColumns = next.config?.customColumns ?? []
      if (fingerprint(rows, customColumns) === fingerprint(snapshot.rows, snapshot.customColumns)) return
      snapshot = { ...snapshot, rows, customColumns, version: snapshot.version + 1 }
      queue.prune(new Set(rows.map(row => row.rowKey))) // drop queued edits for removed assignees
      emit()
    },
    async addColumn(name: string): Promise<string | null> {
      try {
        const { customColumns } = await addCustomColumn(sheetId, name)
        snapshot = { ...snapshot, customColumns, version: snapshot.version + 1 }
        emit()
        return null
      } catch (error) {
        return error instanceof Error && error.message ? error.message : 'Could not add the column.'
      }
    },
    setNotice(text: string) {
      clearTimeout(noticeTimer)
      snapshot = { ...snapshot, notice: text }
      emit()
      if (text) noticeTimer = setTimeout(() => { snapshot = { ...snapshot, notice: '' }; emit() }, 5000)
    },
    dispose() { clearTimeout(noticeTimer); listeners.clear() },
  }
}
export type CapacityState = ReturnType<typeof createCapacityState>