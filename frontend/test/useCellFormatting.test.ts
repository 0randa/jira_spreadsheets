// React test renderer and Vitest: mount the hook and control the save
import { createElement } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// Shared API contracts: saved cells and the save reply
import type { Cell } from '../../shared/api'

// Frontend: the formatting hook, its pure helpers and the types it reads
import { saveCells } from '@/api/cells'
import type { CapacityGridHandle } from '@/features/capacity/capacityGrid'
import type { CapacityState } from '@/features/capacity/capacityState'
import { SAVED_STATUS } from '@/features/grid/saveQueue'
import type { CellBorders, CellFormatting, CellPosition, CellRange, SpreadsheetGridHandle } from '@/features/grid/types'
import type { TableGridHandle } from '@/features/jira-table/JiraTableGrid'
import type { TableState } from '@/features/jira-table/tableState'
import { canFormatCells, clearNeighbourBorders, useCellFormatting } from '@/features/workbook/useCellFormatting'
import type { WorksheetSession } from '@/features/workbook/workbookState'

vi.mock('@/api/cells', () => ({ saveCells: vi.fn() }))

/** A thin grey line, the toolbar's default border. */
const line = { color: '#8590A2', style: 'thin' as const }

/** What a cell with no formatting looks like. */
const plain: CellFormatting = {
  isBold: false, isItalic: false, isStrikethrough: false, fontFamily: 'Arial', fontSize: null,
  fontColor: null, fillColor: null, hAlign: null, borders: null,
}

/**
 * A saved cell with some borders.
 *
 * @param rowIdx its row
 * @param colIdx its column
 * @param borders its saved borders
 * @returns the saved cell
 */
const savedCell = (rowIdx: number, colIdx: number, borders: CellBorders | null): Cell => ({
  sheetId: 'sheet-1', rowIdx, colIdx, kind: 'empty', value: null,
  isBold: false, isItalic: false, fontSize: null, fontColor: null, updatedAt: '', updatedBy: null,
  isStrikethrough: false, fillColor: null, hAlign: null, fontFamily: null, borders,
})

/**
 * An open worksheet, a loaded Blank Grid unless overridden.
 *
 * @param overrides the fields to change
 * @returns the session
 */
const makeSession = (overrides: Partial<WorksheetSession> = {}): WorksheetSession => ({
  id: 'sheet-1',
  load: { state: 'ready', grid: [], cells: [], sheet: { id: 'sheet-1', name: 'Sheet', type: 'blank', order: 0 } },
  cells: null, queue: null, capacity: null, saveStatus: SAVED_STATUS, selection: null, query: null,
  sync: null, table: null, visit: null, changingLines: false, lineError: '', cleanup: [],
  ...overrides,
})

/** Stand-ins for a From Jira table and a capacity store; the hook only checks they're there. */
const someTable = {} as TableState
const someCapacity = {} as CapacityState

/** A Blank Grid's cell state; the hook only queues formatting on it. */
const queueFormatting = vi.fn()
const isWaiting = vi.fn<(key: string) => boolean>(() => false)
const someCells = { queueFormatting, isWaiting } as unknown as NonNullable<WorksheetSession['cells']>

/**
 * A formatting lookup for clearNeighbourBorders, from just the cells' borders.
 *
 * @param bordersByCell borders keyed "row:col"; any other cell has none
 * @returns a currentFormatting stand-in
 */
const formattingFrom = (bordersByCell: Record<string, CellBorders>) =>
  (position: CellPosition): CellFormatting => ({
    ...plain, borders: bordersByCell[`${position.rowIdx}:${position.colIdx}`] ?? null,
  })

/**
 * A one-cell range.
 *
 * @param rowIdx its row
 * @param colIdx its column
 * @returns the range
 */
const oneCell = (rowIdx: number, colIdx: number): CellRange =>
  ({ firstRow: rowIdx, lastRow: rowIdx, firstCol: colIdx, lastCol: colIdx })

describe('clearNeighbourBorders', () => {
  test('clears the touching side of each neighbour and keeps its other sides', () => {
    const changes = clearNeighbourBorders([oneCell(1, 1)], formattingFrom({
      '0:1': { top: line, bottom: line }, // above: keeps its top
      '2:1': { top: line }, // below: nothing left
      '1:0': { right: line, left: line }, // left: keeps its left
      '1:2': { left: line }, // right: nothing left
    }))

    expect(changes).toEqual([
      { position: { rowIdx: 0, colIdx: 1 }, next: { ...plain, borders: { top: line } }, input: { rowIdx: 0, colIdx: 1, borders: { top: line } } },
      { position: { rowIdx: 2, colIdx: 1 }, next: { ...plain, borders: null }, input: { rowIdx: 2, colIdx: 1, borders: null } },
      { position: { rowIdx: 1, colIdx: 0 }, next: { ...plain, borders: { left: line } }, input: { rowIdx: 1, colIdx: 0, borders: { left: line } } },
      { position: { rowIdx: 1, colIdx: 2 }, next: { ...plain, borders: null }, input: { rowIdx: 1, colIdx: 2, borders: null } },
    ])
  })

  test('leaves neighbours with no line on the shared edge alone', () => {
    const changes = clearNeighbourBorders([oneCell(1, 1)], formattingFrom({
      '0:1': { top: line }, // above, but its line is on the far side
      '1:0': { left: line }, // left, also on the far side
    }))

    expect(changes).toEqual([])
  })

  test('skips cells inside the selection', () => {
    // A1:A2 selected; A2's top is shared with A1, so it isn't a neighbour's line
    const changes = clearNeighbourBorders(
      [{ firstRow: 0, lastRow: 1, firstCol: 0, lastCol: 0 }],
      formattingFrom({ '1:0': { top: line } }),
    )

    expect(changes).toEqual([])
  })

  test('finds nothing off the grid edge', () => {
    const lookedUp: CellPosition[] = []
    const lookup = (position: CellPosition) => {
      lookedUp.push(position)
      return plain
    }

    const changes = clearNeighbourBorders([oneCell(0, 0)], lookup)

    expect(changes).toEqual([])
    // the off-grid cells come back with no borders, so they're skipped
    expect(lookedUp).toContainEqual({ rowIdx: -1, colIdx: 0 })
    expect(lookedUp).toContainEqual({ rowIdx: 0, colIdx: -1 })
  })

  test('clears both sides of a neighbour that touches the selection twice, in one change', () => {
    // A1 and B2 selected with Ctrl-click; B1 sits right of A1 and above B2
    const changes = clearNeighbourBorders([oneCell(0, 0), oneCell(1, 1)], formattingFrom({
      '0:1': { top: line, left: line, bottom: line },
    }))

    expect(changes).toEqual([
      { position: { rowIdx: 0, colIdx: 1 }, next: { ...plain, borders: { top: line } }, input: { rowIdx: 0, colIdx: 1, borders: { top: line } } },
    ])
  })

  test('returns nothing for no selection', () => {
    expect(clearNeighbourBorders([], formattingFrom({ '0:0': { top: line } }))).toEqual([])
  })
})

describe('canFormatCells', () => {
  test('is true for a loaded Blank Grid', () => {
    expect(canFormatCells(makeSession())).toBe(true)
  })

  test('is true for From Jira and capacity sheets, which format in their own grid', () => {
    expect(canFormatCells(makeSession({ table: someTable }))).toBe(true)
    expect(canFormatCells(makeSession({ capacity: someCapacity }))).toBe(true)
  })

  test('is false for cell sheets still loading or that failed', () => {
    expect(canFormatCells(makeSession({ load: { state: 'loading' } }))).toBe(false)
    expect(canFormatCells(makeSession({ load: { state: 'error', message: 'Gone' } }))).toBe(false)
  })
})

describe('useCellFormatting', () => {
  let renderer: ReactTestRenderer | undefined
  let formatting!: ReturnType<typeof useCellFormatting>
  let ranges: CellRange[] = []
  // how many changes the row grids keep; 0 means every cell was a Jira cell
  let keptCount = 1
  const capacityFormat = vi.fn(() => keptCount)
  const tableFormat = vi.fn(() => keptCount)
  // every grid's undo steps land here; [undo, redo] per step
  const recordUndo = vi.fn<(undo: () => void, redo: () => void) => void>()
  const gridRef = { current: { getSelectedRanges: () => ranges, recordUndo } as unknown as SpreadsheetGridHandle }
  const capacityRef = { current: {
    getSelectedRanges: () => ranges, getFormat: () => undefined, formatCells: capacityFormat, recordUndo,
  } as unknown as CapacityGridHandle }
  const tableRef = { current: {
    getSelectedRanges: () => ranges, getFormat: () => ({ isBold: true }), formatCells: tableFormat, recordUndo,
  } as unknown as TableGridHandle }

  /**
   * Mounts the hook for a session.
   *
   * @param session the open worksheet, or null
   */
  const mount = (session: WorksheetSession | null) => {
    function Probe() {
      formatting = useCellFormatting(session, gridRef, capacityRef, tableRef)
      return null
    }
    act(() => { renderer = create(createElement(Probe)) })
  }

  /**
   * Uses every toolbar format handler on A1.
   */
  const formatEverything = async () => {
    const a1 = { rowIdx: 0, colIdx: 0 }
    await act(async () => {
      formatting.toggleFormatting(a1, 'isBold')
      formatting.setFillColor(a1, '#ABCDEF')
      formatting.setAlign(a1, 'center')
      formatting.setBorder(a1, { bottom: 'thick' }, false)
      formatting.setBorder(a1, null, false)
    })
  }

  beforeEach(() => {
    queueFormatting.mockClear()
    ranges = []
    keptCount = 1
    vi.clearAllMocks()
    vi.mocked(saveCells).mockImplementation(async (_sheetId, cells) => ({
      results: cells.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true as const })),
    }))
  })

  afterEach(() => {
    if (renderer) act(() => renderer?.unmount())
    renderer = undefined
  })

  test('queues and shows formatting on a loaded Blank Grid', async () => {
    mount(makeSession({ cells: someCells }))

    await act(async () => { formatting.setAlign({ rowIdx: 0, colIdx: 0 }, 'center') })

    expect(queueFormatting).toHaveBeenCalledExactlyOnceWith([{ rowIdx: 0, colIdx: 0, hAlign: 'center' }])
    expect(saveCells).not.toHaveBeenCalled()
    expect(formatting.cellFormatting.get('0:0')?.hAlign).toBe('center')
  })

  test("sends a From Jira sheet's changes to its table, only the parts that change", async () => {
    ranges = [{ firstRow: 1, lastRow: 2, firstCol: 6, lastCol: 6 }]
    mount(makeSession({ table: someTable }))

    await act(async () => {
      // the active cell is bold already, so this turns bold off everywhere
      formatting.toggleFormatting({ rowIdx: 1, colIdx: 6 }, 'isBold')
      formatting.setFillColor({ rowIdx: 1, colIdx: 6 }, '#ABCDEF')
    })

    expect(tableFormat).toHaveBeenNthCalledWith(1, [
      { position: { rowIdx: 1, colIdx: 6 }, format: { isBold: false } },
      { position: { rowIdx: 2, colIdx: 6 }, format: { isBold: false } },
    ])
    expect(tableFormat).toHaveBeenNthCalledWith(2, [
      { position: { rowIdx: 1, colIdx: 6 }, format: { fillColor: '#ABCDEF' } },
      { position: { rowIdx: 2, colIdx: 6 }, format: { fillColor: '#ABCDEF' } },
    ])
    expect(saveCells).not.toHaveBeenCalled()
    expect(formatting.formatError).toBe('')
  })

  test("says Jira columns can't be formatted when a capacity selection has no editable cell", async () => {
    keptCount = 0
    mount(makeSession({ capacity: someCapacity }))

    await act(async () => { formatting.setAlign({ rowIdx: 1, colIdx: 0 }, 'center') })

    expect(capacityFormat).toHaveBeenCalledExactlyOnceWith([{ position: { rowIdx: 1, colIdx: 0 }, format: { hAlign: 'center' } }])
    expect(formatting.formatError).toBe("Jira columns can't be formatted.")
    expect(saveCells).not.toHaveBeenCalled()
  })

  test('formats nothing with no sheet open or while it loads', async () => {
    mount(null)
    await formatEverything()
    act(() => renderer?.unmount())

    mount(makeSession({ load: { state: 'loading' } }))
    await formatEverything()

    expect(saveCells).not.toHaveBeenCalled()
  })

  /**
   * Mounts the hook once, then shows it a refetched copy of the session's saved cells.
   * the same Probe both times, so React keeps the hook's state like it does in the app
   *
   * @param cells what the refetch returned
   */
  const refetchAfterBold = async (cells: Cell[]) => {
    let current = makeSession({ cells: someCells })
    function Probe() {
      formatting = useCellFormatting(current, gridRef, capacityRef, tableRef)
      return null
    }
    act(() => { renderer = create(createElement(Probe)) })
    await act(async () => { formatting.toggleFormatting({ rowIdx: 0, colIdx: 0 }, 'isBold') })
    expect(formatting.cellFormatting.get('0:0')?.isBold).toBe(true)

    current = { ...current, load: { ...current.load, cells } as WorksheetSession['load'] }
    act(() => renderer?.update(createElement(Probe)))
  }

  test('refetched cells replace earlier unsaved formatting, so other viewers\' changes show', async () => {
    isWaiting.mockReturnValue(false)
    // someone else un-bolded A1 after ours saved; the refetch holds their cell
    await refetchAfterBold([{ ...savedCell(0, 0, null), isBold: false }])
    expect(formatting.cellFormatting.get('0:0')?.isBold).toBe(false)
  })

  test('formatting still waiting to save stays on top of a refetch', async () => {
    isWaiting.mockReturnValue(true)
    // the refetch started before our bold was sent, so it doesn't have it yet
    await refetchAfterBold([savedCell(0, 0, null)])
    expect(formatting.cellFormatting.get('0:0')?.isBold).toBe(true)
  })

  test('No Border on a saved sheet also clears a neighbour\'s line', async () => {
    const load = {
      state: 'ready' as const, grid: [], sheet: { id: 'sheet-1', name: 'Sheet', type: 'blank' as const, order: 0 },
      cells: [savedCell(0, 0, { bottom: line }), savedCell(1, 0, { top: line })],
    }
    mount(makeSession({ load, cells: someCells }))

    await act(async () => { formatting.setBorder({ rowIdx: 1, colIdx: 0 }, null, false) })

    expect(queueFormatting).toHaveBeenCalledExactlyOnceWith([
      { rowIdx: 1, colIdx: 0, borders: null },
      { rowIdx: 0, colIdx: 0, borders: null },
    ])
  })

  test('a Blank Grid bold is one undo step that un-bolds and re-bolds just those cells', async () => {
    ranges = [{ firstRow: 0, lastRow: 1, firstCol: 0, lastCol: 0 }]
    mount(makeSession({ cells: someCells }))

    await act(async () => { formatting.toggleFormatting({ rowIdx: 0, colIdx: 0 }, 'isBold') })
    expect(recordUndo).toHaveBeenCalledOnce()
    const [undo, redo] = recordUndo.mock.calls[0]
    queueFormatting.mockClear()

    await act(async () => { undo() })
    expect(queueFormatting).toHaveBeenCalledExactlyOnceWith([
      { rowIdx: 0, colIdx: 0, isBold: false },
      { rowIdx: 1, colIdx: 0, isBold: false },
    ])
    expect(formatting.cellFormatting.get('0:0')?.isBold).toBe(false)

    await act(async () => { redo() })
    expect(queueFormatting).toHaveBeenLastCalledWith([
      { rowIdx: 0, colIdx: 0, isBold: true },
      { rowIdx: 1, colIdx: 0, isBold: true },
    ])
    expect(formatting.cellFormatting.get('0:0')?.isBold).toBe(true)
    // undo and redo don't add steps of their own
    expect(recordUndo).toHaveBeenCalledOnce()
  })

  test('undoing a fill only puts the fill back, not the bold set after the click', async () => {
    mount(makeSession({ cells: someCells }))
    const a1 = { rowIdx: 0, colIdx: 0 }

    await act(async () => { formatting.setFillColor(a1, '#ABCDEF') })
    await act(async () => { formatting.toggleFormatting(a1, 'isBold') })
    const [undoFill] = recordUndo.mock.calls[0]
    queueFormatting.mockClear()

    await act(async () => { undoFill() })
    expect(queueFormatting).toHaveBeenCalledExactlyOnceWith([{ rowIdx: 0, colIdx: 0, fillColor: null }])
    expect(formatting.cellFormatting.get('0:0')).toMatchObject({ fillColor: null, isBold: true })
  })

  test('undo on a From Jira sheet sends the old format parts to its table', async () => {
    mount(makeSession({ table: someTable }))

    // the table says the cell is bold, so this turns it off
    await act(async () => { formatting.toggleFormatting({ rowIdx: 1, colIdx: 6 }, 'isBold') })
    const [undo] = recordUndo.mock.calls[0]
    await act(async () => { undo() })

    expect(tableFormat).toHaveBeenLastCalledWith([{ position: { rowIdx: 1, colIdx: 6 }, format: { isBold: true } }])
  })

  test('a capacity selection of only Jira cells adds no undo step', async () => {
    keptCount = 0
    mount(makeSession({ capacity: someCapacity }))

    await act(async () => { formatting.setAlign({ rowIdx: 1, colIdx: 0 }, 'center') })

    expect(recordUndo).not.toHaveBeenCalled()
  })
})
