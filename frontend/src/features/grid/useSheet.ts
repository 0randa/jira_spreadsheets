// React and Handsontable: manage sheet state and type grid change events
import type { CellChange, ChangeSource } from 'handsontable'
import { useCallback, useEffect, useRef, useState } from 'react'

// Frontend APIs and local logic: load cells, convert edits, and queue ordered saves
import { saveCells } from '@/api/cells'
import { getSheet } from '@/api/sheets'
import { cellsToGrid, changesToInputs } from './grid'
import { createSaveQueue, SAVED_STATUS } from './saveQueue'
import type { SaveQueue } from './saveQueue'
import { createCellState } from './cellState'
import type { CellState } from './cellState'
import type { CellInput } from './types'

type LoadState =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; grid: string[][]; sheet: { id: string; name: string } }

/**
 * Loads the project's sheet and saves edits back to it.
 * the grid array is made once and handed to Handsontable, which edits it in
 * place. never swap it for a new one or edits on screen get wiped
 */
export const useSheet = () => {
  const [load, setLoad] = useState<LoadState>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [saveStatus, setSaveStatus] = useState(SAVED_STATUS)
  const [cells, setCells] = useState<CellState | null>(null)
  const cellsRef = useRef<CellState | null>(null)
  const queueRef = useRef<SaveQueue | null>(null)

  useEffect(() => {
    // strict mode runs this twice in dev, so ignore the stale one
    let cancelled = false
    let unsubscribe = () => {}
    let session: CellState | null = null

    getSheet().then(
      ({ sheet, cells }) => {
        if (cancelled) return
        const { data, jql } = cellsToGrid(cells)
        const queue = createSaveQueue((inputs) => saveCells(sheet.id, inputs))
        unsubscribe = queue.onChange(setSaveStatus)
        session = createCellState(data, jql, queue)
        cellsRef.current = session
        setCells(session)
        setSaveStatus(SAVED_STATUS)
        queueRef.current = queue
        setLoad({ state: 'ready', grid: data, sheet })
      },
      (err: unknown) => {
        if (cancelled) return
        const message = err instanceof Error ? err.message : String(err)
        setLoad({ state: 'error', message })
      },
    )

    return () => {
      cancelled = true
      unsubscribe()
      session?.dispose()
      if (cellsRef.current === session) cellsRef.current = null
    }
  }, [attempt])

  const retryLoad = useCallback(() => {
    setLoad({ state: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  const retrySave = useCallback(() => queueRef.current?.retry(), [])

  // Explicit query writes and user edits share the same ordered save queue.
  const enqueue = useCallback((inputs: CellInput[]) => {
    cellsRef.current?.apply(inputs.map(input => ({
      input, display: input.kind === 'jql' ? `JQL: ${input.value.jql}` : input.value ?? '',
    })))
  }, [])

  const onAfterChange = useCallback(
    (changes: CellChange[] | null, source: ChangeSource) => {
      enqueue(changesToInputs(changes, source))
    },
    [enqueue],
  )

  return {
    load,
    cells,
    saveError: saveStatus.error,
    saveStatus,
    retryLoad,
    retrySave,
    enqueue,
    onAfterChange,
  }
}
