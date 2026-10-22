import { cellKey } from './types'
import type { CellInput, CellPosition, JqlValue } from './types'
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

/** One owner for semantic cell values. Handsontable's array is only the display. */
export function createCellState(data: string[][], jql: Map<string, JqlValue>, queue: SaveQueue) {
  const cells = new Map<string, CellSnapshot>()
  const revisions = new Map<string, number>()
  const queries = new Map<string, CellTicket>()
  let adapter: GridAdapter | null = null
  let alive = true
  let suspended = false
  for (let rowIdx = 0; rowIdx < data.length; rowIdx++) {
    for (let colIdx = 0; colIdx < data[rowIdx].length; colIdx++) {
      const key = cellKey(rowIdx, colIdx)
      const query = jql.get(key)
      const display = data[rowIdx][colIdx]
      const input: CellInput = query
        ? { rowIdx, colIdx, kind: 'jql', value: { ...query } }
        : display ? { rowIdx, colIdx, kind: 'manual', value: display }
          : { rowIdx, colIdx, kind: 'empty', value: null }
      cells.set(key, { input, display })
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
      apply([{ input: { rowIdx: ticket.rowIdx, colIdx: ticket.colIdx, kind: 'jql', value }, display: String(count) }])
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
    refresh(ticket: CellTicket, display: string) {
      const previous = snapshot(ticket)
      if (!current(ticket) || previous?.input.kind !== 'jql' || queries.has(keyOf(ticket)) || adapter?.isEditing?.(ticket)) return
      invalidate(ticket)
      const next = { ...previous, display }
      cells.set(keyOf(ticket), next)
      write([next], 'refresh')
    },
  }
}

export type CellState = ReturnType<typeof createCellState>
