import { useCallback, useEffect, useRef, useState } from 'react'
import type { CellChange, ChangeSource } from 'handsontable'
import { getSheet, saveCells } from '../services/sheet'
import { cellsToGrid, changesToInputs } from './grid'
import { createSaveQueue } from './saveQueue'
import type { SaveQueue } from './saveQueue'
import type { CellInput, JqlValue } from './types'
import { cellKey } from './types'

type LoadState =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; grid: string[][] }

/**
 * Loads the project's sheet and saves edits back to it.
 * the grid array is made once and handed to Handsontable, which edits it in
 * place. never swap it for a new one or edits on screen get wiped
 */
export const useSheet = () => {
  const [load, setLoad] = useState<LoadState>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [saveError, setSaveError] = useState<string | null>(null)
  const jqlRef = useRef(new Map<string, JqlValue>())
  const queueRef = useRef<SaveQueue | null>(null)

  useEffect(() => {
    // strict mode runs this twice in dev, so ignore the stale one
    let cancelled = false
    let unsubscribe = () => {}

    getSheet().then(
      ({ sheet, cells }) => {
        if (cancelled) return
        const { data, jql } = cellsToGrid(cells)
        const queue = createSaveQueue((inputs) => saveCells(sheet.id, inputs))
        unsubscribe = queue.onChange((status) => setSaveError(status.error))
        jqlRef.current = jql
        queueRef.current = queue
        setLoad({ state: 'ready', grid: data })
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
    }
  }, [attempt])

  const retryLoad = useCallback(() => {
    setLoad({ state: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  const retrySave = useCallback(() => queueRef.current?.retry(), [])

  const isJql = useCallback(
    (rowIdx: number, colIdx: number) =>
      jqlRef.current.has(cellKey(rowIdx, colIdx)),
    [],
  )

  // for -23/-29: save cells (incl. jql ones) through the same ordered queue
  const enqueue = useCallback((inputs: CellInput[]) => {
    for (const input of inputs) {
      const key = cellKey(input.rowIdx, input.colIdx)
      if (input.kind === 'jql') jqlRef.current.set(key, input.value)
      else jqlRef.current.delete(key)
    }
    queueRef.current?.enqueue(inputs)
  }, [])

  const onAfterChange = useCallback(
    (changes: CellChange[] | null, source: ChangeSource) => {
      const inputs = changesToInputs(changes, source, isJql)
      if (inputs.length > 0) queueRef.current?.enqueue(inputs)
    },
    [isJql],
  )

  return {
    load,
    saveError,
    retryLoad,
    retrySave,
    isJql,
    enqueue,
    onAfterChange,
  }
}
