import type { RowInput, SaveRowInputsResponse } from '../../../../shared/api'
import type { SaveHandle, SaveStatus } from '@/features/grid/saveQueue'

const SEP = '\u0000'
const keyOf = ({ rowKey, columnKey }: RowInput) => `${rowKey}${SEP}${columnKey}`

export type RowInputQueue = SaveHandle & {
  enqueue: (inputs: RowInput[]) => void
  prune: (liveRowKeys: ReadonlySet<string>) => void
}

export const createRowInputQueue = (
  save: (inputs: RowInput[]) => Promise<SaveRowInputsResponse>,
): RowInputQueue => {
  const pending = new Map<string, RowInput>()
  const failed = new Map<string, string>()
  const listeners = new Set<(status: SaveStatus) => void>()
  let live: ReadonlySet<string> | null = null
  let inFlight = false

  const notify = () => {
    const status: SaveStatus = {
      pending: inFlight || pending.size > 0,
      saving: inFlight,
      unsaved: inFlight || pending.size > 0 || failed.size > 0,
      retryable: !inFlight && pending.size > 0,
      error: [...failed.values()].at(-1) ?? null,
    }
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
        () => { for (const input of batch) failed.delete(keyOf(input)); return true },
        (err: unknown) => {
          const message = err instanceof Error ? err.message : String(err)
          for (const input of batch) {
            const key = keyOf(input)
            if (live && !live.has(input.rowKey)) { failed.delete(key); continue }
            if (!pending.has(key)) pending.set(key, input) // newer edit wins
            failed.set(key, message)
          }
          return false
        },
      )
      .then(ok => { inFlight = false; notify(); if (ok) flush() })
  }

  return {
    enqueue: inputs => {
      for (const input of inputs) pending.set(keyOf(input), input)
      if (inputs.length) flush()
    },
    prune: liveRowKeys => {
      live = liveRowKeys
      for (const [key, input] of pending) if (!liveRowKeys.has(input.rowKey)) pending.delete(key)
      for (const key of failed.keys()) if (!liveRowKeys.has(key.split(SEP)[0])) failed.delete(key)
      notify()
    },
    whenSaved: () => new Promise<void>((resolve, reject) => {
      const check = () => {
        if (inFlight) return
        if (failed.size) { listeners.delete(check); reject(new Error('Save changes successfully before refreshing.')); return }
        if (pending.size === 0) { listeners.delete(check); resolve() }
      }
      listeners.add(check)
      check()
    }),
    retry: flush,
    onChange: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
}