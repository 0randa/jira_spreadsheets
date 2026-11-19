import { getSheet } from '@/api/sheets'
import type { RefreshSheetResponse } from '../../../../shared/api'
import { refreshSheet } from '@/api/sync'
import type { RefreshController } from '@/features/grid/useSheetSync'
import type { CapacityState } from './capacityState'

/** Refresh state when nothing is running. */
const idle = { isRefreshing: false, refreshMessage: '' }

/**
 * Refreshes one Sprint Capacity sheet from Jira and reloads its rows.
 *
 * @param sheetId the capacity sheet
 * @param capacity its row state, which takes the reloaded rows
 * @param onRefreshed gets the response of each refresh that finished, e.g. for its sync times
 * @returns the refresh controller
 */
export function createCapacityRefreshController(sheetId: string, capacity: CapacityState, onRefreshed?: (response: RefreshSheetResponse) => void): RefreshController {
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
  const run = async (silent: boolean) => {
    if (!alive || state.isRefreshing) return
    const ticket = ++generation
    started = true
    update({ isRefreshing: true, refreshMessage: '' })
    let message = ''
    try {
      await capacity.queue.whenSaved() // save pending edits first
      if (!alive || ticket !== generation) return
      const refreshed = await refreshSheet(sheetId) // backend re-reads the sprint from Jira
      if (!alive || ticket !== generation) return
      onRefreshed?.(refreshed)
      const response = await getSheet(sheetId)
      if (!alive || ticket !== generation) return
      capacity.applyServer(response)
      if (!silent) capacity.setNotice(refreshed.template?.changed ? 'Updated from Jira.' : 'Already up to date.')
    } catch (error) {
      message = error instanceof Error && error.message
        ? `Refresh failed: ${error.message}` : 'Refresh failed. Please try again.'
    } finally {
      if (ticket === generation) update({ isRefreshing: false, refreshMessage: message })
    }
  }
  return {
    cancelPending: () => { generation++; update({ isRefreshing: false, refreshMessage: '' }) },
    refresh: () => run(false),
    start: () => { if (!started) void run(true) }, // quiet refresh when the sheet is first opened
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    dispose: () => { alive = false; listeners.clear() },
  }
}