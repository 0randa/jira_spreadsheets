import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'
import type { RunQueryResponse } from '../../../../shared/api'
import { runQuery } from '@/api/queries'
import { errorMessage, noSubscription } from '@/utils'
import { cellKey } from '@/features/grid/types'
import type { CellPosition, SpreadsheetGridHandle } from '@/features/grid/types'
import type { CellState, CellTicket } from '@/features/grid/cellState'
import { EMPTY_FILTER } from './fields'
import { buildFilterJql, parseFilterJql } from './jql'
import { METRIC_REQUIRED } from './types'
import type { FilterState, Metric } from './types'

/** Where the Basic filter's last run is up to. */
type FilterResult =
  | { state: 'loading' }
  | { state: 'success'; result: RunQueryResponse }
  | { state: 'error'; message: string }
  | null

/** The query state before any cell is selected. */
const emptyQuery = { filter: EMPTY_FILTER, jql: '', filterResult: null as FilterResult, rawError: null as string | null }

/**
 * Runs Jira queries for a worksheet's cells.
 * requests belong to a cell session, not the currently mounted grid or tab
 *
 * @param cells the worksheet's cell state, where query results are written
 * @returns the controller: readable state, change handlers and run/cancel
 */
export function createQueryController(cells: CellState) {
  let state = emptyQuery
  let alive = true
  let requestId = 0
  let basicTicket: CellTicket | null = null
  const pending = new Set<CellTicket>()
  const applied = new Map<string, { jql: string; filter: FilterState }>()
  let selectedCell: { key: string; input: unknown } | null = null
  const listeners = new Set<() => void>()
  /** Replaces the state and tells every listener, unless disposed. */
  const update = (next: typeof state) => {
    if (!alive) return
    state = next
    listeners.forEach(listener => listener())
  }
  /** Shows an error under the Basic filter. */
  const error = (message: string) => update({ ...state, filterResult: { state: 'error', message } })
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    error,
    changeFilter(next: FilterState) {
      requestId++
      if (basicTicket) cells.cancelQuery(basicTicket)
      update({ ...state, filter: next, filterResult: null })
    },
    changeJql(jql: string) {
      update({ ...state, jql })
    },
    selectCell(position: CellPosition) {
      const input = cells.snapshot(position)?.input
      const key = cellKey(position.rowIdx, position.colIdx)
      if (selectedCell?.key === key && selectedCell.input === input) return
      selectedCell = { key, input }
      let filter = EMPTY_FILTER
      let jql = ''
      if (input?.kind === 'jql') {
        jql = input.value.jql
        const saved = applied.get(key)
        if (saved?.jql === jql) {
          filter = { ...saved.filter, metric: input.value.metric }
        } else {
          filter = parseFilterJql(jql, input.value.metric) ?? { ...EMPTY_FILTER, metric: input.value.metric }
        }
      }
      update({ ...state, filter, jql })
    },
    async run(position: CellPosition, raw?: string, rawMetric?: Metric) {
      const basic = raw === undefined
      const jql = raw ?? buildFilterJql(state.filter) // made into JQL
      const filter = state.filter
      let metric: Metric | null | undefined = rawMetric
      if (basic) metric = filter.metric
      if (!basic && !metric) throw new Error(METRIC_REQUIRED)
      if (!metric) { error(METRIC_REQUIRED); return }

      if (!basic && !jql.trim()) throw new Error('Enter a JQL query before running it.')

      const ticket = cells.beginQuery(position)
      pending.add(ticket)

      let id = requestId
      if (basic) id = ++requestId
      if (basic) {
        basicTicket = ticket
        update({ ...state, filterResult: { state: 'loading' } })
      } else {
        update({ ...state, rawError: null })
      }

      try {
        const result = await runQuery({ metric, jql })
        if (!alive || (basic && id !== requestId)) return
        const inserted = cells.finishQuery(ticket, { jql, metric }, result.value)
        const key = cellKey(position.rowIdx, position.colIdx)
        if (inserted && basic) applied.set(key, { jql, filter })
        else if (inserted) applied.delete(key)
        // no await since the stale check above, so this is still the latest basic request
        if (basic) update({ ...state, filterResult: inserted ? { state: 'success', result } : null })
      } catch (cause) {
        if (alive && cells.current(ticket)) {
          const text = errorMessage(cause)
          if (basic && id === requestId) error(text)
          if (!basic) { update({ ...state, rawError: text }); throw cause }
        } else if (basic && id === requestId) update({ ...state, filterResult: null })
      } finally {
        pending.delete(ticket)
        cells.cancelQuery(ticket)
        if (basicTicket === ticket) basicTicket = null
      }
    },
    cancelPending() {
      requestId++
      pending.forEach(ticket => cells.cancelQuery(ticket))
      pending.clear()
      basicTicket = null
      update({ ...state, filterResult: null, rawError: null })
    },
    dispose() {
      alive = false
      pending.forEach(ticket => cells.cancelQuery(ticket))
      pending.clear()
      listeners.clear()
    },
  }
}

/** The query controller object that createQueryController returns. */
export type QueryController = ReturnType<typeof createQueryController>

/**
 * Gives the toolbar and query dialog their query state and handlers.
 *
 * @param gridRef the grid, used to check it's ready and to finish open edits
 * @param selectedCellRef the cell a query would land in
 * @param cells the worksheet's cell state, or null before it loads
 * @param retained a controller that outlives this tab, if the sheet keeps one
 * @returns the query state plus handlers for filter, JQL, selection and run
 */
export const useCellQuery = (
  gridRef: RefObject<SpreadsheetGridHandle>,
  selectedCellRef: RefObject<CellPosition | null>,
  cells: CellState | null,
  retained?: QueryController | null,
) => {
  const controller = useMemo(() => retained ?? (cells ? createQueryController(cells) : null), [retained, cells])
  useEffect(() => () => { if (!retained) controller?.dispose() }, [controller, retained])
  const state = useSyncExternalStore(controller?.subscribe ?? noSubscription, controller?.getSnapshot ?? (() => emptyQuery))

  return {
    ...state,
    handleFilterChange: (next: FilterState) => controller?.changeFilter(next),
    handleJqlChange: (jql: string) => controller?.changeJql(jql),
    handleCellSelect: (position: CellPosition) => controller?.selectCell(position),
    handleApplyFilter: async () => {
      const selected = selectedCellRef.current
      if (!selected) { controller?.error('Select a spreadsheet cell first.'); return }
      if (!gridRef.current?.isReady() || !controller) { controller?.error('Spreadsheet is not ready.'); return }
      // finish any open cell edit first, so the query doesn't race it
      gridRef.current.commitEdit()

      await controller.run(selected)
    },
    handleRunJql: async (jql: string, metric: Metric | null) => {
      if (!metric) throw new Error(METRIC_REQUIRED)
      if (!jql.trim()) throw new Error('Enter a JQL query before running it.')
      if (!gridRef.current?.isReady() || !controller) throw new Error('The spreadsheet is not ready yet.')
      const selected = selectedCellRef.current
      if (!selected) throw new Error('Please select a destination cell in the spreadsheet before running your query.')
      gridRef.current.commitEdit()
      await controller.run(selected, jql, metric)
    },
  }
}
