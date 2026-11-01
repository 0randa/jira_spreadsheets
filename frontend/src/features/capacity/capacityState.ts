import type { CustomColumn, GetSheetResponse, RowInput, SprintCapacityRow } from '../../../../shared/api'
import { saveRowInputs } from '@/api/capacity'
import { createRowInputQueue } from './capacityQueue'

export type CapacitySnapshot = { rows: SprintCapacityRow[]; customColumns: CustomColumn[] }

export function createCapacityState(sheetId: string, response: GetSheetResponse) {
  const queue = createRowInputQueue(inputs => saveRowInputs(sheetId, inputs))
  let snapshot: CapacitySnapshot = {
    rows: (response.rows ?? []) as SprintCapacityRow[],
    customColumns: response.config?.customColumns ?? [],
  }
  const listeners = new Set<() => void>()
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
      listeners.forEach(listener => listener())
      queue.enqueue(inputs)
    },
    dispose: () => listeners.clear(),
  }
}
export type CapacityState = ReturnType<typeof createCapacityState>