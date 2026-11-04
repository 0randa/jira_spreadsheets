import { cellsToGrid } from './grid'
import { cellKey } from './types'
import type { Cell, CellInput, CellPosition, JqlValue } from './types'
import type { SaveQueue } from './saveQueue'

export type CellSnapshot = { input: CellInput; display: string }
export type CellAction = { before: CellSnapshot[]; after: CellSnapshot[] }
export type CellTicket = CellPosition & { revision: number }
type GridAdapter = {
  write: (cells: CellSnapshot[], source: 'cell-state' | 'refresh') => void
  record: (action: CellAction) => void
  hasDraft?: () => boolean
  isEditing?: (position: CellPosition) => boolean
}

// result is left out, never null, when there is no saved answer yet
const toSnapshot = (rowIdx: number, colIdx: number, display: string, query?: JqlValue, result?: number): CellSnapshot => ({
  display,
  input: query
    ? { rowIdx, colIdx, kind: 'jql', value: { ...query }, ...(result === undefined ? {} : { result }) }
    : display ? { rowIdx, colIdx, kind: 'manual', value: display }
      : { rowIdx, colIdx, kind: 'empty', value: null },
})

/** Every grid cell as the server has it now. JQL cells show their saved result. */
export const cellsToSnapshots = (saved: Cell[]): CellSnapshot[] => {
  const { data, jql, results } = cellsToGrid(saved)
  return data.flatMap((row, rowIdx) => row.map((display, colIdx) => {
    const key = cellKey(rowIdx, colIdx)
    return toSnapshot(rowIdx, colIdx, display, jql.get(key), results.get(key))
  }))
}

const sameCell = (a: CellSnapshot, b: CellSnapshot) =>
  a.display === b.display && JSON.stringify(a.input) === JSON.stringify(b.input)

/** One owner for semantic cell values. Handsontable's array is only the display. */
export function createCellState(data: string[][], jql: Map<string, JqlValue>, queue: SaveQueue, results = new Map<string, number>()) {
  const cells = new Map<string, CellSnapshot>()
  const revisions = new Map<string, number>()
  const queries = new Map<string, CellTicket>()
  let adapter: GridAdapter | null = null
  let alive = true
  let suspended = false
  for (let rowIdx = 0; rowIdx < data.length; rowIdx++) {
    for (let colIdx = 0; colIdx < data[rowIdx].length; colIdx++) {
      const key = cellKey(rowIdx, colIdx)
      cells.set(key, toSnapshot(rowIdx, colIdx, data[rowIdx][colIdx], jql.get(key), results.get(key)))
    }
  }
  const keyOf = (position: CellPosition) => cellKey(position.rowIdx, position.colIdx)
  const current = (ticket: CellTicket) => alive && (revisions.get(keyOf(ticket)) ?? 0) === ticket.revision
  const invalidate = (position: CellPosition) => {
    const key = keyOf(position)
    revisions.set(key, (revisions.get(key) ?? 0) + 1)
    queries.delete(key)
  }
  const snapshot = (position: CellPosition) => cells.get(keyOf(position))
  const write = (next: CellSnapshot[], source: 'cell-state' | 'refresh') => {
    if (adapter) adapter.write(next, source)
    else for (const { input, display } of next) data[input.rowIdx][input.colIdx] = display
  }
  const apply = (next: CellSnapshot[], record = true) => {
    if (!alive || suspended || !next.length) return
    const before = next.map(({ input }) => snapshot(input)).filter((cell): cell is CellSnapshot => Boolean(cell))
    if (before.length !== next.length) throw new Error('Cell is outside the worksheet.')
    for (const cell of next) {
      invalidate(cell.input)
      cells.set(keyOf(cell.input), cell)
    }
    write(next, 'cell-state')
    if (record) adapter?.record({ before, after: next })
    queue.enqueue(next.map(cell => cell.input))
  }
  return {
    suspend(value: boolean) { suspended = value },
    snapshot,
    hasDraft: () => adapter?.hasDraft?.() ?? false,
    current,
    invalidate,
    apply,
    attach(next: GridAdapter) { adapter = next; return () => { if (adapter === next) adapter = null } },
    dispose() { alive = false; adapter = null; queries.clear() },
    beginQuery(position: CellPosition): CellTicket {
      invalidate(position)
      const ticket = { ...position, revision: revisions.get(keyOf(position)) ?? 0 }
      queries.set(keyOf(position), ticket)
      return ticket
    },
    cancelQuery(ticket: CellTicket) { if (current(ticket)) invalidate(ticket) },
    finishQuery(ticket: CellTicket, value: JqlValue, count: number) {
      if (!current(ticket) || adapter?.isEditing?.(ticket)) return false
      apply([{ input: { rowIdx: ticket.rowIdx, colIdx: ticket.colIdx, kind: 'jql', value, result: count }, display: String(count) }])
      return true
    },
    async prepareRefresh() {
      await queue.whenSaved()
      const tickets = new Map<string, CellTicket>()
      if (alive) for (const [key, { input }] of cells) {
        if (input.kind === 'jql' && !queries.has(key) && !adapter?.isEditing?.(input)) {
          tickets.set(key, { rowIdx: input.rowIdx, colIdx: input.colIdx, revision: revisions.get(key) ?? 0 })
        }
      }
      return tickets
    },
    /** Shows a refreshed answer. A count also becomes the saved result a later paste or undo re-saves. */
    refresh(ticket: CellTicket, display: string, count: number | null = null) {
      const previous = snapshot(ticket)
      if (!current(ticket) || previous?.input.kind !== 'jql' || queries.has(keyOf(ticket)) || adapter?.isEditing?.(ticket)) return
      invalidate(ticket)
      const input = count === null ? previous.input : { ...previous.input, result: count }
      const next = { input, display }
      cells.set(keyOf(ticket), next)
      write([next], 'refresh')
    },
    /** Waits for our own saves, then notes each cell's revision before a refetch. */
    async prepareRemote() {
      await queue.whenSaved()
      return new Map(revisions)
    },
    /** Shows another viewer's saved cells. Skips anything touched here since prepareRemote. */
    remote(seen: Map<string, number>, next: CellSnapshot[]) {
      if (!alive) return
      const changed = next.filter(cell => {
        const key = keyOf(cell.input)
        const previous = cells.get(key)
        return previous && (revisions.get(key) ?? 0) === (seen.get(key) ?? 0) && !queries.has(key) &&
          !adapter?.isEditing?.(cell.input) && !sameCell(previous, cell)
      })
      for (const cell of changed) {
        invalidate(cell.input)
        cells.set(keyOf(cell.input), cell)
      }
      // not recorded or queued: it's already saved, and isn't this user's to undo
      if (changed.length) write(changed, 'refresh')
    },
  }
}

export type CellState = ReturnType<typeof createCellState>
