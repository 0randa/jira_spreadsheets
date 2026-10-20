// React: track query status and invalidate stale Basic-filter responses
import { useRef, useState } from 'react'
import type { RefObject } from 'react'

// Shared API contracts: the count returned by a query
import type { RunQueryResponse } from '../../../../shared/api'

// Frontend API and filter logic: execute queries and describe their grid writes
import { runQuery } from '@/api/queries'
import type { CellInput, CellPosition, SpreadsheetGridHandle } from '@/features/grid/types'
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
  enqueue: (inputs: CellInput[]) => void,
) => {
  const [filter, setFilter] = useState(EMPTY_FILTER)
  const [filterResult, setFilterResult] = useState<FilterResult>(null)
  const filterRequestRef = useRef(0)

  const handleFilterChange = (next: typeof filter) => {
    filterRequestRef.current += 1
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

    if (!grid?.isReady()) {
      setFilterResult({
        state: 'error',
        message: 'Spreadsheet is not ready.',
      })
      return
    }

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

      grid.writeCell(
        selected,
        String(result.value),
        'jql-result',
      )

      enqueue([
        {
          rowIdx: selected.rowIdx,
          colIdx: selected.colIdx,
          kind: 'jql',
          value: { jql, metric: 'count' },
        },
      ])

      setFilterResult({ state: 'success', result })
    } catch (error) {
      if (filterRequestRef.current === requestId) {
        setFilterResult({
          state: 'error',
          message:
            error instanceof Error ? error.message : String(error),
        })
      }
    }
  }

  const handleRunJql = async (jql: string) => {
    if (!jql.trim()) throw new Error('Enter a JQL query before running it.')

    const grid = gridRef.current
    const selected = selectedCellRef.current

    if (!grid?.isReady()) {
      throw new Error('The spreadsheet is not ready yet.')
    }

    if (!selected) {
      throw new Error(
        'Please select a destination cell in the spreadsheet before running your query.',
      )
    }

    const { rowIdx, colIdx } = selected

    const response = await runQuery({
      metric: 'count',
      jql,
    })

    grid.writeCell(
      { rowIdx, colIdx },
      String(response.value),
      'jql-result',
    )

    enqueue([
      {
        rowIdx,
        colIdx,
        kind: 'jql',
        value: { jql, metric: 'count' },
      },
    ])
  }


  return { filter, filterResult, handleFilterChange, handleApplyFilter, handleRunJql }
}
