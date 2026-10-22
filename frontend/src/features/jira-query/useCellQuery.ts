// React: track query status and invalidate stale Basic-filter responses
import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

// Shared API contracts: the count returned by a query
import type { RunQueryResponse } from '../../../../shared/api'

// Frontend API and filter logic: execute queries and describe their grid writes
import { runQuery } from '@/api/queries'
import type { CellPosition, SpreadsheetGridHandle } from '@/features/grid/types'
import type { CellState, CellTicket } from '@/features/grid/cellState'
import { EMPTY_FILTER } from './fields'
import { buildFilterJql } from './jql'

type FilterResult =
  | { state: 'loading' }
  | { state: 'success'; result: RunQueryResponse }
  | { state: 'error'; message: string }
  | null

export const useCellQuery = (
  gridRef: RefObject<SpreadsheetGridHandle>,
  selectedCellRef: RefObject<CellPosition | null>,
  cells: CellState | null,
) => {
  const [filter, setFilter] = useState(EMPTY_FILTER)
  const [filterResult, setFilterResult] = useState<FilterResult>(null)
  const filterRequestRef = useRef(0)
  const pending = useRef(new Set<CellTicket>())
  const basicTicket = useRef<CellTicket | null>(null)
  useEffect(() => {
    const requests = pending.current
    return () => {
      filterRequestRef.current += 1
      for (const ticket of requests) cells?.cancelQuery(ticket)
      requests.clear()
    }
  }, [cells])

  const handleFilterChange = (next: typeof filter) => {
    filterRequestRef.current += 1
    if (basicTicket.current) cells?.cancelQuery(basicTicket.current)
    setFilter(next)
    setFilterResult(null)
  }

  const handleApplyFilter = async () => {
    const selected = selectedCellRef.current
    const grid = gridRef.current

    if (!selected) {
      setFilterResult({
        state: 'error',
        message: 'Select a spreadsheet cell first.',
      })
      return
    }

    if (!grid?.isReady() || !cells) {
      setFilterResult({
        state: 'error',
        message: 'Spreadsheet is not ready.',
      })
      return
    }

    grid.commitEdit()
    const ticket = cells.beginQuery(selected)
    pending.current.add(ticket)
    basicTicket.current = ticket
    const jql = buildFilterJql(filter)
    const requestId = ++filterRequestRef.current

    setFilterResult({ state: 'loading' })

    try {
      const result = await runQuery({
        metric: 'count',
        jql,
      })

      // Ignore stale results if the filter changed during execution.
      if (filterRequestRef.current !== requestId) return

      if (!cells.finishQuery(ticket, { jql, metric: 'count' }, result.value)) {
        setFilterResult(null)
        return
      }

      setFilterResult({ state: 'success', result })
    } catch (error) {
      if (filterRequestRef.current === requestId && cells.current(ticket)) {
        setFilterResult({
          state: 'error',
          message:
            error instanceof Error ? error.message : String(error),
        })
      } else if (filterRequestRef.current === requestId) {
        setFilterResult(null)
      }
    } finally {
      pending.current.delete(ticket)
      cells.cancelQuery(ticket)
      if (basicTicket.current === ticket) basicTicket.current = null
    }
  }

  const handleRunJql = async (jql: string) => {
    if (!jql.trim()) throw new Error('Enter a JQL query before running it.')

    const grid = gridRef.current
    const selected = selectedCellRef.current

    if (!grid?.isReady() || !cells) {
      throw new Error('The spreadsheet is not ready yet.')
    }

    if (!selected) {
      throw new Error(
        'Please select a destination cell in the spreadsheet before running your query.',
      )
    }

    grid.commitEdit()
    const ticket = cells.beginQuery(selected)
    pending.current.add(ticket)
    try {
      const response = await runQuery({ metric: 'count', jql })
      cells.finishQuery(ticket, { jql, metric: 'count' }, response.value)
    } catch (error) {
      if (cells.current(ticket)) throw error
    } finally {
      pending.current.delete(ticket)
      cells.cancelQuery(ticket)
    }
  }


  return { filter, filterResult, handleFilterChange, handleApplyFilter, handleRunJql }
}
