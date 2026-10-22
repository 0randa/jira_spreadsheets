// React: track refresh requests and access the mounted grid
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

// Shared API contracts: refreshed query counts and errors
import type { RefreshSheetResponse } from '../../../../shared/api'

// Frontend API and local grid logic: fetch counts and locate their destination cells
import { refreshSheet } from '@/api/sync'
import { cellReferenceToPosition } from './grid'
import { cellKey } from './types'
import type { SpreadsheetGridHandle } from './types'
import type { CellState, CellTicket } from './cellState'

type RefreshState = {
  data: string[][] | null
  pending: boolean
  message: string
}

const applyRefresh = (
  gridRef: RefObject<SpreadsheetGridHandle>,
  response: RefreshSheetResponse,
  cells: CellState,
  tickets: Map<string, CellTicket>,
) => {
  const grid = gridRef.current
  if (!grid?.isReady()) throw new Error('Spreadsheet is not ready.')

  for (const result of response.results) {
    const position = cellReferenceToPosition(result.cell)
    if (!position) continue
    const ticket = tickets.get(cellKey(position.rowIdx, position.colIdx))
    if (ticket) cells.refresh(ticket, result.ok ? String(result.count) : `#ERROR: ${result.error}`)
  }
}

const refreshFailure = (error: unknown) => {
  console.error('Failed to refresh sheet:', error)
  return 'Refresh failed. Please try again.'
}

/** Refresh saved JQL definitions on load and on demand, without enqueueing counts. */
export const useSheetSync = (
  data: string[][] | null,
  gridRef: RefObject<SpreadsheetGridHandle>,
  cells: CellState | null,
) => {
  const [state, setState] = useState<RefreshState>({ data: null, pending: false, message: '' })
  const inFlight = useRef(false)
  const generation = useRef(0)

  useEffect(() => {
    if (!data || !cells) return
    const session = ++generation.current
    let cancelled = false
    inFlight.current = true

    // Automatic pending state is derived from the loaded grid identity below.
    // Effects only publish the asynchronous result, avoiding a cascading render
    // just to announce the start of a request.
    const loadCounts = async () => {
      let message = ''
      try {
        const tickets = await cells.prepareRefresh()
        if (cancelled) return
        const response = await refreshSheet()
        if (cancelled) return
        applyRefresh(gridRef, response, cells, tickets)
      } catch (error) {
        if (cancelled) return
        message = refreshFailure(error)
      }
      if (!cancelled) {
        inFlight.current = false
        setState({ data, pending: false, message })
      }
    }

    void loadCounts()
    return () => {
      cancelled = true
      if (generation.current === session) generation.current += 1
      inFlight.current = false
    }
  }, [data, gridRef, cells])

  const refresh = useCallback(async () => {
    if (inFlight.current || !cells) return
    const session = generation.current
    inFlight.current = true
    setState({ data, pending: true, message: '' })

    let message = ''
    try {
      gridRef.current?.commitEdit()
      const tickets = await cells.prepareRefresh()
      if (session !== generation.current) return
      const response = await refreshSheet()
      if (session === generation.current) applyRefresh(gridRef, response, cells, tickets)
    } catch (error) {
      if (session !== generation.current) return
      message = refreshFailure(error)
    } finally {
      if (session === generation.current) {
        inFlight.current = false
        setState({ data, pending: false, message })
      }
    }
  }, [data, gridRef, cells])

  return {
    refresh,
    isRefreshing: Boolean(data && state.data !== data) || state.pending,
    refreshMessage: state.data === data ? state.message : '',
  }
}
