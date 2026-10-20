// React: track refresh requests and access the mounted grid
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

// Shared API contracts: refreshed query counts and errors
import type { RefreshSheetResponse } from '../../../../shared/api'

// Frontend API and local grid logic: fetch counts and locate their destination cells
import { refreshSheet } from '@/api/sync'
import { cellReferenceToPosition } from './grid'
import type { SpreadsheetGridHandle } from './types'

type RefreshState = {
  data: string[][] | null
  pending: boolean
  message: string
}

const applyRefresh = (
  gridRef: RefObject<SpreadsheetGridHandle>,
  response: RefreshSheetResponse,
) => {
  const grid = gridRef.current
  if (!grid?.isReady()) throw new Error('Spreadsheet is not ready.')

  for (const result of response.results) {
    const position = cellReferenceToPosition(result.cell)
    if (!position) continue
    grid.writeCell(position, result.ok ? result.count : `#ERROR: ${result.error}`, 'refresh')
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
) => {
  const [state, setState] = useState<RefreshState>({ data: null, pending: false, message: '' })
  const inFlight = useRef(false)

  useEffect(() => {
    if (!data) return
    let cancelled = false
    inFlight.current = true

    // Automatic pending state is derived from the loaded grid identity below.
    // Effects only publish the asynchronous result, avoiding a cascading render
    // just to announce the start of a request.
    const loadCounts = async () => {
      let message = ''
      try {
        const response = await refreshSheet()
        if (cancelled) return
        applyRefresh(gridRef, response)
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
      inFlight.current = false
    }
  }, [data, gridRef])

  const refresh = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    setState({ data, pending: true, message: '' })

    let message = ''
    try {
      applyRefresh(gridRef, await refreshSheet())
    } catch (error) {
      message = refreshFailure(error)
    } finally {
      inFlight.current = false
      setState({ data, pending: false, message })
    }
  }, [data, gridRef])

  return {
    refresh,
    isRefreshing: Boolean(data && state.data !== data) || state.pending,
    refreshMessage: state.data === data ? state.message : '',
  }
}
