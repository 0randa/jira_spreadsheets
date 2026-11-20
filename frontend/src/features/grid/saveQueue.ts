// Local grid definitions: queued cell writes, save responses, and coordinate keys
import { positionToReference } from './grid'
import { errorMessage } from '@/utils'
import { cellKey } from './types'
import type { CellInput, SaveCellsResponse } from './types'

/** What the save indicator needs to know about the queue right now. */
export type SaveStatus = {
  pending: boolean
  saving: boolean
  unsaved: boolean
  retryable: boolean
  error: string | null
}

/** The parts of the queue other code may use: wait, retry and listen. */
export type SaveHandle = Pick<SaveQueue, 'whenSaved' | 'retry' | 'onChange'>

/** The status when nothing is waiting and nothing has failed. */
export const SAVED_STATUS: SaveStatus = { pending: false, saving: false, unsaved: false, retryable: false, error: null }

/** Queues cell edits and saves them in order. */
export type SaveQueue = {
  enqueue: (inputs: CellInput[]) => void
  whenSaved: (ignoreRejected?: boolean) => Promise<void>
  isRejected: (key: string) => boolean
  isWaiting: (key: string) => boolean
  retry: () => void
  onChange: (listener: (status: SaveStatus) => void) => () => void
}

/**
 * Combines two unsaved changes to one cell, the newer one winning.
 * formatting from both is kept, so bold then typing saves both.
 * only one value is kept, so an old Jira count can't stick to new text
 *
 * @param older the change already waiting, if any
 * @param newer the change that came after it
 * @returns the one change to send
 */
const mergeInput = (older: CellInput | undefined, newer: CellInput): CellInput => {
  if (!older) return newer
  if (newer.kind === undefined) return { ...older, ...newer } as CellInput
  // the newer value replaces the older one whole; only the older formatting stays
  const olderFormat: Record<string, unknown> = { ...older }
  delete olderFormat.kind
  delete olderFormat.value
  delete olderFormat.result
  return { ...olderFormat, ...newer } as CellInput
}

/**
 * Sends cell edits to the backend one save at a time.
 * edits made while a save is running are merged (last edit wins) and go out
 * together next, so saves can't land out of order and nothing piles up.
 * if a save fails its cells are kept and sent again on the next edit or retry
 *
 * @param save sends a batch of cells to the backend
 * @returns the queue: enqueue, whenSaved, isRejected, isWaiting, retry and onChange
 */
export const createSaveQueue = (
  save: (inputs: CellInput[]) => Promise<SaveCellsResponse>,
): SaveQueue => {
  const pending = new Map<string, CellInput>()
  // cells whose last save failed and why, cleared once they save ok
  const failed = new Map<string, string>()
  const listeners = new Set<(status: SaveStatus) => void>()
  let inFlight = false
  // the cells of the batch being sent right now
  let sending = new Set<string>()

  /** Tells every listener the queue's current status. */
  const notify = () => {
    const error = [...failed.values()].at(-1) ?? null
    const status: SaveStatus = {
      pending: inFlight || pending.size > 0,
      saving: inFlight,
      unsaved: inFlight || pending.size > 0 || failed.size > 0,
      retryable: !inFlight && pending.size > 0,
      error,
    }
    for (const listener of listeners) listener(status)
  }

  /**
   * Notes which cells of a finished batch saved, and which didn't.
   *
   * @param batch the cells that were sent
   * @param results what the backend said about each cell
   * @returns whether every sent cell got an answer, so the next batch can go
   */
  const recordResults = (batch: CellInput[], results: SaveCellsResponse['results']) => {
    let allAcknowledged = true
    // looked up by cell, since a full-sheet paste is thousands of cells
    const resultByCell = new Map(results.map(item => [cellKey(item.rowIdx, item.colIdx), item]))
    for (const input of batch) {
      const key = cellKey(input.rowIdx, input.colIdx)
      const result = resultByCell.get(key)
      if (!result) {
        allAcknowledged = false
        const newer = pending.get(key)
        pending.set(key, newer ? mergeInput(input, newer) : input)
        failed.set(key, `No save acknowledgement for ${positionToReference(input)}.`)
      } else if (result.ok) {
        failed.delete(key)
      } else {
        // the backend said no to this value, resending won't help
        const name = positionToReference(result)
        failed.set(key, `${name}: ${result.error}`)
      }
    }
    return allAcknowledged
  }

  /** Sends the pending cells as one save, then sends the next batch if this one went through. */
  const flush = async () => {
    if (inFlight || pending.size === 0) return

    const batch = [...pending.values()]
    sending = new Set(batch.map(input => cellKey(input.rowIdx, input.colIdx)))
    pending.clear()
    inFlight = true
    notify()

    let ok = false
    try {
      const { results } = await save(batch)
      ok = recordResults(batch, results)
    } catch (err) {
      // put the batch back, under any newer edit to the same cell
      const message = errorMessage(err)
      for (const input of batch) {
        const key = cellKey(input.rowIdx, input.colIdx)
        const newer = pending.get(key)
        pending.set(key, newer ? mergeInput(input, newer) : input)
        failed.set(key, message)
      }
    } finally {
      inFlight = false
      sending = new Set()
      notify()
    }
    // after a failure wait for the next edit or retry, don't hammer it
    if (ok) void flush()
  }

  return {
    enqueue: (inputs) => {
      for (const input of inputs) {
        const key = cellKey(input.rowIdx, input.colIdx)
        pending.set(key, mergeInput(pending.get(key), input))
      }
      if (inputs.length > 0) void flush()
    },
    whenSaved: (ignoreRejected = false) => new Promise<void>((resolve, reject) => {
      const check = () => {
        if (inFlight) return
        // a rejected cell never resends, so live updates shouldn't wait on it
        const blocking = ignoreRejected ? [...failed.keys()].some(key => pending.has(key)) : failed.size > 0
        if (blocking) { listeners.delete(check); reject(new Error('Save changes successfully before refreshing.')); return }
        if (pending.size === 0) { listeners.delete(check); resolve() }
      }
      listeners.add(check)
      check()
    }),
    isRejected: (key) => failed.has(key) && !pending.has(key),
    isWaiting: (key) => pending.has(key) || sending.has(key),
    retry: () => void flush(),
    onChange: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
