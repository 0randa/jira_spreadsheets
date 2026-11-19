import type { RowInput, SaveRowInputsResponse } from '../../../../shared/api'
import type { SaveHandle, SaveStatus } from '@/features/grid/saveQueue'
import { errorMessage } from '@/utils'

/** Splits the row key from the column key inside a queue key, a character that can't be in either. */
const SEP = '\u0000'
/**
 * Builds the key that names one cell in the queue's maps.
 *
 * @param input the edit to name
 * @returns the row key and column key joined by SEP
 */
const keyOf = ({ rowKey, columnKey }: RowInput) => `${rowKey}${SEP}${columnKey}`

/**
 * Waits in ms before each automatic retry of a failed save.
 * transient failures (sheet busy, network) retry by themselves,
 * after the last delay the error is shown with a manual Retry button
 */
const RETRY_DELAYS = [1000, 2000, 4000, 8000]

/**
 * The Sprint Capacity save queue: the shared save handle plus its row edits.
 * enqueue adds edits, prune drops edits for rows that are gone, unsaved lists
 * edits the server hasn't confirmed, dropColumn forgets a deleted column
 */
export type RowInputQueue = SaveHandle & {
  enqueue: (inputs: RowInput[]) => void
  prune: (liveRowKeys: ReadonlySet<string>) => void
  unsaved: () => RowInput[]
  dispose: () => void
  dropColumn: (columnKey: string) => void
}

/**
 * Merges two edits of the same cell, the newer one winning.
 * a part the newer edit leaves out (value or format) keeps the older one,
 * e.g. a bold toggle doesn't lose the typed value
 *
 * @param older the edit already queued, if any
 * @param newer the edit that just came in
 * @returns the combined edit
 */
const merge = (older: RowInput | undefined, newer: RowInput): RowInput => {
  const value = newer.value !== undefined ? newer.value : older?.value
  const format = older?.format || newer.format ? { ...older?.format, ...newer.format } : undefined
  return {
    rowKey: newer.rowKey,
    columnKey: newer.columnKey,
    ...(value === undefined ? {} : { value }),
    ...(format ? { format } : {}),
  }
}

/**
 * Sends Sprint Capacity edits to the backend one save at a time.
 * a failed save is put back (under any newer edit) and retried with a growing
 * delay, so an edit is never reported saved before the server confirms it.
 * edits for rows or columns that were removed meanwhile are dropped
 *
 * @param save sends a batch of edits to the backend
 * @returns the queue: enqueue, prune, unsaved, dropColumn, whenSaved, retry, onChange and dispose
 */
export const createRowInputQueue = (
  save: (inputs: RowInput[]) => Promise<SaveRowInputsResponse>,
): RowInputQueue => {
  const pending = new Map<string, RowInput>()
  const failed = new Map<string, string>()
  const listeners = new Set<(status: SaveStatus) => void>()
  let live: ReadonlySet<string> | null = null
  const deadColumns = new Set<string>()
  let inFlight = false
  let batch: RowInput[] = []
  let attempts = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let alive = true

  const notify = () => {
    const waiting = timer !== undefined
    const status: SaveStatus = {
      pending: inFlight || waiting || pending.size > 0,
      saving: inFlight || waiting,
      unsaved: inFlight || waiting || pending.size > 0 || failed.size > 0,
      retryable: !inFlight && !waiting && pending.size > 0,
      error: [...failed.values()].at(-1) ?? null,
    }
    for (const listener of [...listeners]) listener(status)
  }

  const flush = () => {
    if (!alive || inFlight || pending.size === 0) return
    clearTimeout(timer)
    timer = undefined
    batch = [...pending.values()]
    pending.clear()
    inFlight = true
    notify()
    save(batch)
      .then(
        () => {
          for (const input of batch) failed.delete(keyOf(input))
          attempts = 0
          return true
        },
        (err: unknown) => {
          const message = errorMessage(err)
          for (const input of batch) {
            if (live && !live.has(input.rowKey)) continue // the row is gone, drop the edit
            if (deadColumns.has(input.columnKey)) continue
            const key = keyOf(input)
            // a newer edit wins, but only for the parts it sets,
            // e.g. a newer bold toggle keeps this failed value
            const newer = pending.get(key)
            if (newer) pending.set(key, merge(input, newer))
            else pending.set(key, input)
          }
          if (pending.size === 0) { attempts = 0; return false } // nothing left to retry
          if (attempts < RETRY_DELAYS.length) {
            timer = setTimeout(() => { timer = undefined; flush() }, RETRY_DELAYS[attempts++])
          } else {
            for (const input of batch) {
              const key = keyOf(input)
              if (pending.has(key)) failed.set(key, message)
            }
          }
          return false
        },
      )
      .then(ok => {
        inFlight = false
        batch = []
        notify()
        if (ok) flush()
      })
  }

  return {
    enqueue: inputs => {
      if (!alive) return
      for (const input of inputs) pending.set(keyOf(input), merge(pending.get(keyOf(input)), input))      
      if (inputs.length) flush()
    },
    prune: liveRowKeys => {
      live = liveRowKeys
      for (const [key, input] of pending) if (!liveRowKeys.has(input.rowKey)) pending.delete(key)
      for (const key of failed.keys()) if (!liveRowKeys.has(key.split(SEP)[0])) failed.delete(key)
      notify()
    },
    // edits the server hasn't confirmed yet, oldest first
    unsaved: () => [...(inFlight ? batch : []), ...pending.values()].filter(input => !deadColumns.has(input.columnKey)),
    dropColumn: columnKey => {
      deadColumns.add(columnKey)
      for (const [key, input] of pending) if (deadColumns.has(input.columnKey)) pending.delete(key)
      for (const key of failed.keys()) if (deadColumns.has(key.split(SEP)[1])) failed.delete(key)
      notify()
    },
    whenSaved: () => new Promise<void>((resolve, reject) => {
      const check = () => {
        if (inFlight || timer !== undefined) return
        if (failed.size) { listeners.delete(check); reject(new Error('Save changes successfully before refreshing.')); return }
        if (pending.size === 0) { listeners.delete(check); resolve() }
      }
      listeners.add(check)
      check()
    }),
    retry: () => { attempts = 0; flush() },
    onChange: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    dispose: () => { alive = false; clearTimeout(timer); timer = undefined; listeners.clear() },
  }
}