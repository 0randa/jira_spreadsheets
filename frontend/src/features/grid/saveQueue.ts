// Local grid definitions: queued cell writes, save responses, and coordinate keys
import { cellKey } from './types'
import type { CellInput, SaveCellsResponse } from './types'

export type SaveStatus = { pending: boolean; error: string | null }

export type SaveQueue = {
  enqueue: (inputs: CellInput[]) => void
  retry: () => void
  onChange: (listener: (status: SaveStatus) => void) => () => void
}

const toMessage = (err: unknown) =>
  err instanceof Error ? err.message : String(err)

// A1-style name for error messages
const cellName = (rowIdx: number, colIdx: number) =>
  `${String.fromCharCode(65 + colIdx)}${rowIdx + 1}`

/**
 * Sends cell edits to the backend one save at a time.
 * edits made while a save is running are merged (last edit wins) and go out
 * together next, so saves can't land out of order and nothing piles up.
 * if a save fails its cells are kept and sent again on the next edit or retry
 */
export const createSaveQueue = (
  save: (inputs: CellInput[]) => Promise<SaveCellsResponse>,
): SaveQueue => {
  const pending = new Map<string, CellInput>()
  // cells whose last save failed and why, cleared once they save ok
  const failed = new Map<string, string>()
  const listeners = new Set<(status: SaveStatus) => void>()
  let inFlight = false

  const notify = () => {
    const error = [...failed.values()].at(-1) ?? null
    const status = { pending: inFlight || pending.size > 0, error }
    for (const listener of listeners) listener(status)
  }

  const flush = () => {
    if (inFlight || pending.size === 0) return

    const batch = [...pending.values()]
    pending.clear()
    inFlight = true
    notify()

    save(batch)
      .then(
        ({ results }) => {
          for (const result of results) {
            const key = cellKey(result.rowIdx, result.colIdx)
            if (result.ok) {
              failed.delete(key)
            } else {
              // the backend said no to this value, resending won't help
              const name = cellName(result.rowIdx, result.colIdx)
              failed.set(key, `${name}: ${result.error}`)
            }
          }
          return true
        },
        (err: unknown) => {
          // put the batch back, unless the cell was edited again meanwhile
          const message = toMessage(err)
          for (const input of batch) {
            const key = cellKey(input.rowIdx, input.colIdx)
            if (!pending.has(key)) pending.set(key, input)
            failed.set(key, message)
          }
          return false
        },
      )
      .then((ok) => {
        inFlight = false
        notify()
        // after a failure wait for the next edit or retry, don't hammer it
        if (ok) flush()
      })
  }

  return {
    enqueue: (inputs) => {
      for (const input of inputs) {
        pending.set(cellKey(input.rowIdx, input.colIdx), input)
      }
      if (inputs.length > 0) flush()
    },
    retry: flush,
    onChange: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
