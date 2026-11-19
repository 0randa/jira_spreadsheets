import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'
import type { RefreshSheetResponse } from '../../../../shared/api'
import { refreshSheet } from '@/api/sync'
import { noSubscription } from '@/utils'
import { cellReferenceToPosition } from './grid'
import { cellKey } from './types'
import type { SpreadsheetGridHandle } from './types'
import type { CellState } from './cellState'

const idle = { isRefreshing: false, refreshMessage: '' }

/**
 * Retain refresh state and revision tickets with their originating worksheet.
 *
 * @param sheetId the worksheet to refresh
 * @param cells its cell state, which takes the new results
 * @param onRefreshed gets the response of each refresh that finished, e.g. for its sync times
 * @returns the refresh controller
 */
export function createRefreshController(sheetId: string, cells: CellState, onRefreshed?: (response: RefreshSheetResponse) => void) {
  let state = idle
  let alive = true
  let started = false
  let generation = 0
  const listeners = new Set<() => void>()
  const update = (next: typeof state) => {
    if (!alive) return
    state = next
    listeners.forEach(listener => listener())
  }
  const refresh = async () => {
    if (!alive || state.isRefreshing) return
    const ticket = ++generation
    started = true
    update({ isRefreshing: true, refreshMessage: '' })
    let message = ''
    try {
      const tickets = await cells.prepareRefresh()
      if (!alive || ticket !== generation) return
      const response = await refreshSheet(sheetId)
      if (!alive || ticket !== generation) return
      onRefreshed?.(response)
      for (const result of response.results) {
        const position = cellReferenceToPosition(result.cell)
        if (!position) continue
        const ticket = tickets.get(cellKey(position.rowIdx, position.colIdx))
        if (!ticket) continue
        if (result.ok) cells.refresh(ticket, String(result.count), result.count)
        else cells.refresh(ticket, `#ERROR: ${result.error}`)
      }
    } catch {
      message = 'Refresh failed. Please try again.'
    } finally {
      if (ticket === generation) update({ isRefreshing: false, refreshMessage: message })
    }
  }
  return {
    cancelPending: () => { generation++; update({ isRefreshing: false, refreshMessage: '' }) },
    refresh,
    start: () => { if (!started) void refresh() },
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    dispose: () => { alive = false; listeners.clear() },
  }
}
export type RefreshController = ReturnType<typeof createRefreshController>

export const useSheetSync = (
  sheetId: string | null,
  data: string[][] | null,
  gridRef: RefObject<SpreadsheetGridHandle>,
  cells: CellState | null,
  retained?: RefreshController | null,
) => {
  const controller = useMemo(() => retained ?? (sheetId && cells && data ? createRefreshController(sheetId, cells) : null),
    [retained, sheetId, cells, data])
  useEffect(() => {
    controller?.start()
    return () => { if (!retained) controller?.dispose() }
  }, [controller, retained])
  const state = useSyncExternalStore(controller?.subscribe ?? noSubscription, controller?.getSnapshot ?? (() => idle))
  return { ...state, refresh: async () => { gridRef.current?.commitEdit(); await controller?.refresh() } }
}
