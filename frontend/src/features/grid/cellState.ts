import { cellsToGrid } from './grid'
import { cellKey } from './types'
import type { Cell, CellInput, CellPosition, JqlValue } from './types'
import type { SaveQueue } from './saveQueue'

/** One cell's saved input plus the text the grid shows for it. */
export type CellSnapshot = { input: CellInput; display: string }

/** One undoable user action: the cells before and after it. */
export type CellAction = { before: CellSnapshot[]; after: CellSnapshot[] }

/** A cell's revision when a query or refresh started, so late results can be dropped. */
export type CellTicket = CellPosition & { revision: number }

/** What the mounted grid gives cell state, so cell state never touches Handsontable. */
type GridAdapter = {
  write: (cells: CellSnapshot[], source: 'cell-state' | 'refresh') => void
  record: (action: CellAction) => void
  hasDraft?: () => boolean
  isEditing?: (position: CellPosition) => boolean
  clearHistory?: () => void
}

/**
 * Builds a cell's snapshot from what we know about it.
 * result is left out, never null, when there is no saved answer yet
 *
 * @param rowIdx the cell's row, 0-based
 * @param colIdx the cell's column, 0-based
 * @param display the text the grid shows
 * @param query the cell's JQL, if it's a Jira cell
 * @param result the saved count for that JQL, if there is one
 * @returns the snapshot: jql if there's a query, else manual if there's text, else empty
 */
const toSnapshot = (rowIdx: number, colIdx: number, display: string, query?: JqlValue, result?: number): CellSnapshot => {
  if (query) {
    const input: CellInput = { rowIdx, colIdx, kind: 'jql', value: { ...query } }
    if (result !== undefined) input.result = result
    return { display, input }
  }
  if (display) {
    return { display, input: { rowIdx, colIdx, kind: 'manual', value: display } }
  }
  return { display, input: { rowIdx, colIdx, kind: 'empty', value: null } }
}

/**
 * Every grid cell as the server has it now. JQL cells show their saved result.
 *
 * @param saved the cells the server returned
 * @returns one snapshot for each grid cell, empty ones included
 */
export const cellsToSnapshots = (saved: Cell[]): CellSnapshot[] => {
  const { data, jql, results } = cellsToGrid(saved)
  return data.flatMap((row, rowIdx) => row.map((display, colIdx) => {
    const key = cellKey(rowIdx, colIdx)
    return toSnapshot(rowIdx, colIdx, display, jql.get(key), results.get(key))
  }))
}

/**
 * Whether two snapshots hold the same text and the same input.
 *
 * @param a one snapshot
 * @param b the other snapshot
 * @returns true when both match
 */
const sameCell = (a: CellSnapshot, b: CellSnapshot) =>
  a.display === b.display && JSON.stringify(a.input) === JSON.stringify(b.input)

/**
 * One owner for semantic cell values. Handsontable's array is only the display.
 *
 * @param data the grid's text, row by row
 * @param jql each Jira cell's query, by cell key
 * @param queue where changed cells get saved
 * @param results each Jira cell's saved count, by cell key
 * @returns the cell state: edits, query tickets, refreshes and remote updates
 */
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
  /** The map key for a cell position. */
  const keyOf = (position: CellPosition) => cellKey(position.rowIdx, position.colIdx)
  /** Whether a query is running on the cell or the user is typing in it. */
  const isBusy = (position: CellPosition) =>
    queries.has(keyOf(position)) || Boolean(adapter?.isEditing?.(position))
  /** Whether a ticket is still the latest for its cell (and cell state is alive). */
  const current = (ticket: CellTicket) => alive && (revisions.get(keyOf(ticket)) ?? 0) === ticket.revision
  /** Bumps the cell's revision so older tickets stop counting, and drops its running query. */
  const invalidate = (position: CellPosition) => {
    const key = keyOf(position)
    revisions.set(key, (revisions.get(key) ?? 0) + 1)
    queries.delete(key)
  }
  /** The cell's current snapshot, or undefined outside the grid. */
  const snapshot = (position: CellPosition) => cells.get(keyOf(position))
  /** Shows cells in the grid, or straight in the data array when no grid is mounted. */
  const write = (next: CellSnapshot[], source: 'cell-state' | 'refresh') => {
    if (adapter) adapter.write(next, source)
    else {
      for (const { input, display } of next) data[input.rowIdx][input.colIdx] = display
    }
  }
  /** Saves a user-level change: updates state, shows it, records undo and queues the save. Throws if a cell is outside the worksheet. */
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
    /** Saves toolbar formatting through the same queue as edits, so the two can't land out of order. */
    queueFormatting(inputs: CellInput[]) {
      if (!alive || suspended || !inputs.length) return
      // a rejected cell sends its value again with the format, so it stays rejected:
      // a format-only save would pass and show text the server never took as saved
      queue.enqueue(inputs.map(input => {
        const rejected = queue.isRejected(keyOf(input))
        const shown = snapshot(input)
        return rejected && shown ? { ...shown.input, ...input } as CellInput : input
      }))
    },
    /** Whether a cell (by cellKey) has a change still waiting to save, e.g. formatting made during a refetch. */
    isWaiting: (key: string) => queue.isWaiting(key),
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
      if (!alive) return tickets
      for (const [key, { input }] of cells) {
        if (input.kind === 'jql' && !isBusy(input)) {
          tickets.set(key, { rowIdx: input.rowIdx, colIdx: input.colIdx, revision: revisions.get(key) ?? 0 })
        }
      }
      return tickets
    },
    /** Shows a refreshed answer. A count also becomes the saved result a later paste or undo re-saves. */
    refresh(ticket: CellTicket, display: string, count: number | null = null) {
      const previous = snapshot(ticket)
      if (!current(ticket) || previous?.input.kind !== 'jql' || isBusy(ticket)) return
      invalidate(ticket)
      const input = count === null ? previous.input : { ...previous.input, result: count }
      const next = { input, display }
      cells.set(keyOf(ticket), next)
      write([next], 'refresh')
    },
    /** Waits for our own saves (not rejected ones), then notes each cell's revision before a refetch. */
    async prepareRemote() {
      await queue.whenSaved(true)
      return new Map(revisions)
    },
    /** Shows another viewer's saved cells. Skips anything touched here since prepareRemote. */
    remote(seen: Map<string, number>, next: CellSnapshot[]) {
      if (!alive) return
      const changed = next.filter(cell => {
        const key = keyOf(cell.input)
        const previous = cells.get(key)
        if (!previous) return false
        const untouchedSincePrepare = (revisions.get(key) ?? 0) === (seen.get(key) ?? 0)
        const isInUse = isBusy(cell.input)
        // a rejected cell keeps the user's value next to its error until they fix it
        const isRejected = queue.isRejected(key)
        const isDifferent = !sameCell(previous, cell)
        return untouchedSincePrepare && !isInUse && !isRejected && isDifferent
      })
      for (const cell of changed) {
        invalidate(cell.input)
        cells.set(keyOf(cell.input), cell)
      }
      // not recorded or queued: it's already saved, and isn't this user's to undo
      if (!changed.length) return
      write(changed, 'refresh')
      // events don't say whether lines moved, and old steps would undo into the wrong cells
      adapter?.clearHistory?.()
    },
  }
}

/** The cell state object that createCellState returns. */
export type CellState = ReturnType<typeof createCellState>
