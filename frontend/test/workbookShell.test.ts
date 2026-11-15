vi.mock('@atlaskit/modal-dialog', () => ({
  default: () => null, ModalHeader: () => null, ModalTitle: () => null, ModalBody: () => null, ModalFooter: () => null,
}))
import { createElement, forwardRef, useEffect, useImperativeHandle } from 'react'
import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { WorkbookShell } from '@/features/workbook/WorkbookShell'
import { SheetBadges } from '@/features/workbook/SheetBadges'
import { WorkbookMessages } from '@/features/workbook/WorkbookMessages'
import { getSheet, listSheets, createSheet } from '@/api/sheets'
import { saveCells } from '@/api/cells'
import { refreshSheet } from '@/api/sync'
import { runQuery } from '@/api/queries'
import type { GetSheetResponse, RunQueryResponse, SaveCellsResponse } from '../../shared/api'
import type { CellState } from '@/features/grid/cellState'
import type { CellRange, SpreadsheetGridHandle } from '@/features/grid/types'

vi.mock('@/api/sheets', () => ({ getSheet: vi.fn(), listSheets: vi.fn(), createSheet: vi.fn() , markSheetSeen: vi.fn(async () => ({ ok: true as const })) }))
vi.mock('@/api/cells', () => ({ saveCells: vi.fn() }))
vi.mock('@/api/sync', () => ({ refreshSheet: vi.fn() }))
vi.mock('@/api/queries', () => ({ runQuery: vi.fn() }))
// vi.mock('@atlaskit/icon/core/add', () => ({ default: () => null }))
// vi.mock('@atlaskit/icon/core/arrow-left', () => ({ default: () => null }))
// vi.mock('@atlaskit/icon/core/download', () => ({ default: () => null }))
// vi.mock('@atlaskit/icon/core/refresh', () => ({ default: () => null }))
// vi.mock('@atlaskit/icon/core/chevron-left', () => ({ default: () => null }))
// vi.mock('@atlaskit/icon/core/chevron-right', () => ({ default: () => null }))
// vi.mock('@atlaskit/icon/core/cross', () => ({ default: () => null }))
vi.mock('@/features/workbook/icons', () => Object.fromEntries(
  ['AddIcon', 'ArrowLeftIcon', 'DownloadIcon', 'RefreshIcon', 'ChevronLeftIcon', 'ChevronRightIcon', 'CrossIcon',
    'GridIcon', 'WorkItemIcon', 'SprintIcon', 'UploadIcon'].map(name => [name, () => null]),
))
// the sprint picker's Select loads compiled CSS that Node can't import
vi.mock('@atlaskit/select', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/status-error', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/undo', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/redo', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/copy', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/clipboard', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/text-bold', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/text-italic', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/filter', () => ({ default: () => null }))
vi.mock('@atlaskit/popup/compositional/popup', () => ({
  Popup: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
vi.mock('@atlaskit/popup/compositional/popup-trigger', () => ({
  PopupTrigger: ({ children }: { children: (props: object) => ReactNode }) => children({}),
}))
vi.mock('@atlaskit/popup/compositional/popup-content', () => ({
  PopupContent: ({ children }: { children: () => ReactNode }) => children(),
}))

// Keep real sheet/query/refresh hooks; replace DOM-dependent rendering only.
vi.mock('@atlaskit/button/default/button', () => ({
  default: forwardRef<HTMLButtonElement, {
    children: ReactNode; onClick: () => void; isSelected?: boolean; 'aria-current'?: string
    isDisabled?: boolean; 'aria-label'?: string
  }>((props, ref) => createElement('button', {
    ref, onClick: props.onClick, 'aria-current': props['aria-current'],
    disabled: props.isDisabled, 'aria-label': props['aria-label'],
  }, props.children)),
}))
vi.mock('@atlaskit/textfield', () => ({
  default: forwardRef<HTMLInputElement, Record<string, unknown>>((props, ref) => createElement('input', { ...props, ref })),
}))
vi.mock('@atlaskit/button/icon/button', () => ({
  default: ({ label, onClick }: { label: string; onClick: () => void }) =>
    createElement('button', { onClick, 'aria-label': label }, label),
}))
vi.mock('@atlaskit/primitives', () => ({
  xcss: (value: unknown) => value,
  Pressable: ({ children, onClick, 'aria-label': label }: {
    children: ReactNode; onClick: () => void; 'aria-label': string
  }) => createElement('button', { onClick, 'aria-label': label }, children),
}))
type MockToolbarProps = {
  queryControl: ReactNode
  onSetFillColor: (position: { rowIdx: number; colIdx: number }, fillColor: string | null) => void
  onSetBorder: (position: { rowIdx: number; colIdx: number }, lines: { bottom: 'thick' } | null, inside: boolean) => void
}
vi.mock('@/features/toolbar/SpreadsheetToolbar', () => ({
  SpreadsheetToolbar: ({ queryControl, onSetFillColor, onSetBorder }: MockToolbarProps) => {
    // stand in for picking a swatch or a border while A1 is selected
    const fillButton = createElement('button', {
      onClick: () => onSetFillColor({ rowIdx: 0, colIdx: 0 }, '#ABCDEF'),
    }, 'Fill A1')
    const topBorderButton = createElement('button', {
      onClick: () => onSetBorder({ rowIdx: 0, colIdx: 0 }, { bottom: 'thick' }, false),
    }, 'Thick bottom border A1')
    const noBorderButton = createElement('button', {
      onClick: () => onSetBorder({ rowIdx: 1, colIdx: 1 }, null, false),
    }, 'No border B2')
    return createElement('div', null, queryControl, fillButton, topBorderButton, noBorderButton)
  },
}))
vi.mock('@/features/jira-query/CellQueryDialog', () => ({
  CellQueryDialog: ({ onRunJql }: { onRunJql: (jql: string, metric: 'count') => Promise<void> }) =>
    createElement('button', { onClick: () => onRunJql('status = Done', 'count') }, 'Run raw query'),
}))

// ranges is what the grid reports as selected, [] means just the active cell
const grid = vi.hoisted(() => ({ mounted: vi.fn(), unmounted: vi.fn(), write: vi.fn(), ranges: [] as CellRange[] }))
vi.mock('@/features/grid/SpreadsheetGrid', () => ({
  SpreadsheetGrid: forwardRef<SpreadsheetGridHandle, Record<string, unknown>>((props, ref) => {
    useEffect(() => {
      grid.mounted()
      return () => { grid.unmounted() }
    }, [])
    const cells = props.cells as CellState | null
    useEffect(() => cells?.attach({
      write: (values, source) => values.forEach(({ input, display }) => grid.write(
        { rowIdx: input.rowIdx, colIdx: input.colIdx }, display, source === 'refresh' ? 'refresh' : 'jql-result')),
      record: () => {},
    }), [cells])
    useImperativeHandle(ref, () => ({
      isReady: () => true,
      commitEdit: () => {},
      getData: () => [],
      undo: () => {},
      redo: () => {},
      writeCell: grid.write,
      copy: () => {},
      paste: async () => {},
      getSelectedRanges: () => grid.ranges,
    }), [])
    return createElement('div', { ...props, 'data-testid': 'mock-grid' })
  }),
}))

let renderer: ReactTestRenderer | undefined
const emptySheet: GetSheetResponse = { sheet: { id: 'saved-sheet', name: 'Delivery summary', type: 'blank', order: 0 }, columnWidths: {}, cells: [] }

beforeEach(() => {
  grid.ranges = []
  vi.clearAllMocks()
  vi.mocked(listSheets).mockResolvedValue({ sheets: [emptySheet.sheet] })
  vi.mocked(getSheet).mockResolvedValue(emptySheet)
  vi.mocked(refreshSheet).mockResolvedValue({ results: [] })
  vi.mocked(saveCells).mockImplementation(async (_sheetId, cells) => ({
    results: cells.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true })),
  }))
})

afterEach(() => {
  if (renderer) act(() => renderer?.unmount())
  renderer = undefined
})

async function openWorkbook() {
  await act(async () => { renderer = create(createElement(WorkbookShell)) })
  return renderer!.root
}

function button(label: string) {
  return renderer!.root.findAllByType('button').find(
    (node) => node.props['aria-label'] === label || node.children.includes(label),
  )!
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('chooser cards and Back preserve the existing named sheet and mounted grid', async () => {
  const root = await openWorkbook()
  expect(root.findByType('header').findByType('h2').children).toEqual(['Spreadsheets'])
  expect(root.findByType('header').findAllByType('button')).toEqual([button('Refresh'), button('Export')])
  expect(button('Export').props.onClick).toBeTypeOf('function')
  expect(button('Refresh').props.disabled).toBe(false)
  expect(button('Delivery summary').props['aria-current']).toBe('page')
  expect(root.findByProps({ id: 'worksheet-content' }).findAllByType('h2')).toHaveLength(0)
  const originalData = root.findByProps({ 'data-testid': 'mock-grid' }).props.data

  act(() => button('Add worksheet').props.onClick())
  expect(button('Refresh').props.disabled).toBe(true)
  for (const name of ['Sprint Capacity Planning']) {
    act(() => button(name).props.onClick())
    expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Choose a sprint')
    act(() => button('Back').props.onClick())
    expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Start your spreadsheet')
  }
  act(() => button('Back').props.onClick())
  expect(root.findByProps({ id: 'worksheet-content' }).findAllByType('h2')).toHaveLength(0)
  expect(button('Refresh').props.disabled).toBe(false)
  expect(root.findByProps({ 'data-testid': 'mock-grid' }).props.data).toBe(originalData)
  expect(grid.mounted).toHaveBeenCalledOnce()
  expect(grid.unmounted).not.toHaveBeenCalled()
  expect(getSheet).toHaveBeenCalledOnce()
  expect(saveCells).not.toHaveBeenCalled()
})

test('the header names the open sheet\'s type, with no sprint on a blank sheet', async () => {
  const root = await openWorkbook()
  const header = root.findByType('header')
  const pills = header.findAll(node => node.type === 'span' && node.children.includes('Blank Grid'))
  expect(pills).toHaveLength(1)
  expect(header.findAll(node => node.props['aria-label']?.startsWith?.('Sprint:'))).toHaveLength(0)
})

test('an imported CSV sheet reads as Blank Grid in the header', async () => {
  const csvSheet = { ...emptySheet.sheet, type: 'import_csv' as const }
  vi.mocked(listSheets).mockResolvedValue({ sheets: [csvSheet] })
  vi.mocked(getSheet).mockResolvedValue({ ...emptySheet, sheet: csvSheet })
  const root = await openWorkbook()
  const header = root.findByType('header')
  expect(header.findAll(node => node.type === 'span' && node.children.includes('Blank Grid'))).toHaveLength(1)
  expect(header.findAll(node => node.type === 'span' && node.children.includes('Import CSV'))).toHaveLength(0)
})

test('the header shows no type pill while the chooser is open', async () => {
  const root = await openWorkbook()
  act(() => button('Add worksheet').props.onClick())
  const header = root.findByType('header')
  expect(header.findAll(node => node.type === 'span' && node.children.includes('Blank Grid'))).toHaveLength(0)
  act(() => button('Back').props.onClick())
  expect(root.findByType('header').findAll(node => node.type === 'span' && node.children.includes('Blank Grid'))).toHaveLength(1)
})

test('an in-flight edit can fail under the chooser and retry on the same sheet', async () => {
  const request = deferred<SaveCellsResponse>()
  vi.mocked(saveCells).mockImplementationOnce(() => request.promise)
  const root = await openWorkbook()
  const data = root.findByProps({ 'data-testid': 'mock-grid' }).props.data
  act(() => {
    data[0][0] = 'Keep this edit'
    root.findByProps({ 'data-testid': 'mock-grid' }).props.onChange([[0, 0, '', 'Keep this edit']], 'edit')
    button('Add worksheet').props.onClick()
  })
  await act(async () => { request.reject(new Error('Save unavailable')) })
  expect(root.findAllByProps({ role: 'alert' })[0].children.join(' ')).toContain('Save unavailable')
  act(() => button('Delivery summary').props.onClick())
  expect(root.findByProps({ 'data-testid': 'mock-grid' }).props.data[0][0]).toBe('Keep this edit')
  await act(async () => { button('Retry').props.onClick() })
  expect(saveCells).toHaveBeenLastCalledWith('saved-sheet', [
    { rowIdx: 0, colIdx: 0, kind: 'manual', value: 'Keep this edit' },
  ])
  expect(root.findAllByProps({ role: 'alert' })).toHaveLength(0)
})

test('a query completing under the chooser still writes and saves to the original grid', async () => {
  const request = deferred<RunQueryResponse>()
  vi.mocked(runQuery).mockReturnValue(request.promise)
  const root = await openWorkbook()
  act(() => root.findByProps({ 'data-testid': 'mock-grid' }).props.onSelection({ rowIdx: 2, colIdx: 1 }))
  let operation!: Promise<void>
  act(() => {
    operation = button('Run raw query').props.onClick()
    button('Add worksheet').props.onClick()
  })
  await act(async () => {
    request.resolve({ metric: 'count', value: 12, approximate: true })
    await operation
  })
  expect(grid.write).toHaveBeenCalledWith({ rowIdx: 2, colIdx: 1 }, '12', 'jql-result')
  expect(saveCells).toHaveBeenCalledWith('saved-sheet', [
    { rowIdx: 2, colIdx: 1, kind: 'jql', value: { jql: 'status = Done', metric: 'count' }, result: 12 },
  ])
  expect(grid.unmounted).not.toHaveBeenCalled()
})

test('refresh completes under the chooser without reloading the sheet', async () => {
  vi.mocked(getSheet).mockResolvedValue({ ...emptySheet, cells: [{
    sheetId: 'saved-sheet', rowIdx: 0, colIdx: 0, kind: 'jql', value: { jql: '', metric: 'count' },
    result: null, syncedAt: null,
    isBold: false, isItalic: false, fontSize: null, fontColor: null, updatedAt: '', updatedBy: null,
    isStrikethrough: false, fillColor: null, hAlign: null, fontFamily: null, borders: null,
  }] })
  const root = await openWorkbook()
  const request = deferred<Awaited<ReturnType<typeof refreshSheet>>>()
  vi.mocked(refreshSheet).mockReturnValueOnce(request.promise)
  act(() => {
    button('Refresh').props.onClick()
  })
  expect(button('Refresh').props.disabled).toBe(true)
  expect(button('Refresh').findByType('span').children.join('')).toContain('Refreshing...')
  act(() => button('Add worksheet').props.onClick())
  await act(async () => { request.resolve({ results: [{ cell: 'A1', ok: true, count: 7 }] }) })
  act(() => button('Delivery summary').props.onClick())
  expect(button('Refresh').props.disabled).toBe(false)
  expect(grid.write).toHaveBeenCalledWith({ rowIdx: 0, colIdx: 0 }, '7', 'refresh')
  expect(getSheet).toHaveBeenCalledOnce()
  expect(root.findByProps({ id: 'worksheet-content' }).findAllByType('h2')).toHaveLength(0)
})

test('a saved fill colour reaches the grid and a new one is saved', async () => {
  vi.mocked(getSheet).mockResolvedValue({ ...emptySheet, cells: [{
    sheetId: 'saved-sheet', rowIdx: 0, colIdx: 0, kind: 'manual', value: 'hello',
    isBold: false, isItalic: false, fontSize: null, fontColor: null, updatedAt: '', updatedBy: null,
    isStrikethrough: false, fillColor: '#FFF59D', hAlign: null, fontFamily: null, borders: null,
  }] })
  const root = await openWorkbook()
  const fillColorInGrid = () => {
    const gridProps = root.findByProps({ 'data-testid': 'mock-grid' }).props
    return gridProps.cellFormatting.get('0:0').fillColor
  }
  expect(fillColorInGrid()).toBe('#FFF59D')

  await act(async () => { button('Fill A1').props.onClick() })

  expect(saveCells).toHaveBeenCalledWith('saved-sheet', [{ rowIdx: 0, colIdx: 0, fillColor: '#ABCDEF' }])
  expect(fillColorInGrid()).toBe('#ABCDEF')
})

test('a fill colour that fails to save goes back to the saved one', async () => {
  vi.mocked(getSheet).mockResolvedValue({ ...emptySheet, cells: [{
    sheetId: 'saved-sheet', rowIdx: 0, colIdx: 0, kind: 'manual', value: 'hello',
    isBold: false, isItalic: false, fontSize: null, fontColor: null, updatedAt: '', updatedBy: null,
    isStrikethrough: false, fillColor: '#FFF59D', hAlign: null, fontFamily: null, borders: null,
  }] })
  vi.mocked(saveCells).mockRejectedValueOnce(new Error('Sheet busy'))
  const root = await openWorkbook()

  await act(async () => { button('Fill A1').props.onClick() })

  const gridProps = root.findByProps({ 'data-testid': 'mock-grid' }).props
  expect(gridProps.cellFormatting.get('0:0').fillColor).toBe('#FFF59D')
  expect(root.findAllByProps({ role: 'alert' }).map(node => node.children.join(' ')).join(' '))
    .toContain("Couldn't save formatting: Sheet busy")
})

test('a fill colour reaches every selected cell in one save', async () => {
  vi.mocked(getSheet).mockResolvedValue(emptySheet)
  const root = await openWorkbook()
  grid.ranges = [{ firstRow: 0, lastRow: 1, firstCol: 0, lastCol: 1 }]

  await act(async () => { button('Fill A1').props.onClick() })

  expect(saveCells).toHaveBeenCalledExactlyOnceWith('saved-sheet', [
    { rowIdx: 0, colIdx: 0, fillColor: '#ABCDEF' }, { rowIdx: 0, colIdx: 1, fillColor: '#ABCDEF' },
    { rowIdx: 1, colIdx: 0, fillColor: '#ABCDEF' }, { rowIdx: 1, colIdx: 1, fillColor: '#ABCDEF' },
  ])
  const gridProps = root.findByProps({ 'data-testid': 'mock-grid' }).props
  expect(gridProps.cellFormatting.get('1:1').fillColor).toBe('#ABCDEF')
})

test('the formula bar shows the selected cell\'s formula, not its result', async () => {
  vi.mocked(getSheet).mockResolvedValue({ ...emptySheet, cells: [{
    sheetId: 'saved-sheet', rowIdx: 0, colIdx: 0, kind: 'formula', value: '=1+1',
    isBold: false, isItalic: false, fontSize: null, fontColor: null, updatedAt: '', updatedBy: null,
    isStrikethrough: false, fillColor: null, hAlign: null, fontFamily: null, borders: null,
  }] })
  const root = await openWorkbook()

  act(() => root.findByProps({ 'data-testid': 'mock-grid' }).props.onSelection({ rowIdx: 0, colIdx: 0 }))

  expect(root.findByProps({ 'aria-label': 'Selected cell' }).children).toEqual(['A1'])
  expect(root.findByProps({ 'aria-label': 'Cell contents' }).props.value).toBe('=1+1')
})

test('pressing Enter in the formula bar saves the edit like typing in the cell', async () => {
  const root = await openWorkbook()
  act(() => root.findByProps({ 'data-testid': 'mock-grid' }).props.onSelection({ rowIdx: 0, colIdx: 0 }))
  const formulaBar = () => root.findByProps({ 'aria-label': 'Cell contents' })

  act(() => formulaBar().props.onFocus())
  act(() => formulaBar().props.onChange({ currentTarget: { value: 'hello' } }))
  // Enter blurs the box, and leaving the box is what saves
  const blurFormulaBar = () => formulaBar().props.onBlur()
  await act(async () => {
    formulaBar().props.onKeyDown({ key: 'Enter', preventDefault: () => {}, currentTarget: { blur: blurFormulaBar } })
  })

  expect(saveCells).toHaveBeenCalledWith('saved-sheet', [{ rowIdx: 0, colIdx: 0, kind: 'manual', value: 'hello' }])
  expect(formulaBar().props.value).toBe('hello')
})

test('a thick bottom border keeps the top border the cell already has', async () => {
  const savedTop = { color: '#000000', style: 'thin' as const }
  vi.mocked(getSheet).mockResolvedValue({ ...emptySheet, cells: [{
    sheetId: 'saved-sheet', rowIdx: 0, colIdx: 0, kind: 'formula', value: '=1+1',
    isBold: false, isItalic: false, fontSize: null, fontColor: null, updatedAt: '', updatedBy: null,
    isStrikethrough: false, fillColor: null, hAlign: null, fontFamily: null, borders: { top: savedTop },
  }] })
  const root = await openWorkbook()

  await act(async () => { button('Thick bottom border A1').props.onClick() })

  const expectedBorders = { top: savedTop, bottom: { color: '#8590A2', style: 'thick' } }
  expect(saveCells).toHaveBeenCalledWith('saved-sheet', [{ rowIdx: 0, colIdx: 0, borders: expectedBorders }])
  const gridProps = root.findByProps({ 'data-testid': 'mock-grid' }).props
  expect(gridProps.cellFormatting.get('0:0').borders).toEqual(expectedBorders)
})

test('No Border also clears the neighbours\' lines along the cell\'s edges', async () => {
  const line = { color: '#8590A2', style: 'thin' as const }
  const savedCell = (rowIdx: number, colIdx: number, borders: object) => ({
    sheetId: 'saved-sheet', rowIdx, colIdx, kind: 'empty' as const, value: null,
    isBold: false, isItalic: false, fontSize: null, fontColor: null, updatedAt: '', updatedBy: null,
    isStrikethrough: false, fillColor: null, hAlign: null, fontFamily: null, borders,
  })
  vi.mocked(getSheet).mockResolvedValue({ ...emptySheet, cells: [
    savedCell(1, 1, { top: line, right: line, bottom: line, left: line }), // B2, being cleared
    savedCell(0, 1, { top: line, bottom: line }), // B1 above: keeps its top
    savedCell(2, 1, { top: line }), // B3 below: nothing left
    savedCell(1, 0, { top: line }), // A2 left: no line on B2's edge, untouched
  ] })
  const root = await openWorkbook()

  await act(async () => { button('No border B2').props.onClick() })

  expect(saveCells).toHaveBeenCalledWith('saved-sheet', [
    { rowIdx: 1, colIdx: 1, borders: null },
    { rowIdx: 0, colIdx: 1, borders: { top: line } },
    { rowIdx: 2, colIdx: 1, borders: null },
  ])
  const formatting = root.findByProps({ 'data-testid': 'mock-grid' }).props.cellFormatting
  expect(formatting.get('1:1').borders).toBeNull()
  expect(formatting.get('0:1').borders).toEqual({ top: line })
  expect(formatting.get('2:1').borders).toBeNull()
  expect(formatting.get('1:0').borders).toEqual({ top: line })
})

test('Refresh is disabled until the listed worksheet has loaded', async () => {
  const request = deferred<GetSheetResponse>()
  vi.mocked(getSheet).mockReturnValue(request.promise)
  const root = await openWorkbook()
  expect(root.findByType('header').findByType('h2').children).toEqual(['Spreadsheets'])
  expect(button('Refresh').props.disabled).toBe(true)
  await act(async () => { request.resolve(emptySheet) })
  expect(root.findByType('header').findAllByType('button')).toEqual([button('Refresh'), button('Export')])
  expect(button('Export').props.onClick).toBeTypeOf('function')
  expect(button('Refresh').props.disabled).toBe(false)
})


test('empty startup shows cards without Back or tabs; creation activates the persisted worksheet', async () => {
  vi.mocked(listSheets).mockResolvedValue({ sheets: [] })
  vi.mocked(createSheet).mockResolvedValue({ sheet: emptySheet.sheet })
  const root = await openWorkbook()
  expect(root.findAllByType('nav')).toHaveLength(0)
  expect(button('Back')).toBeUndefined()
  expect(getSheet).not.toHaveBeenCalled()
  await act(async () => { button('Blank Grid').props.onClick() })
  expect(createSheet).toHaveBeenCalledExactlyOnceWith({ type: 'blank' })
  expect(getSheet).toHaveBeenCalledWith('saved-sheet')
  expect(button('Delivery summary').props['aria-current']).toBe('page')
  expect(grid.mounted).toHaveBeenCalledOnce()
})

test('switching commits the editor, mounts one grid, and returning reuses the retained values', async () => {
  const second = { id: 's2', name: 'Second', type: 'blank' as const, order: 1 }
  vi.mocked(listSheets).mockResolvedValue({ sheets: [emptySheet.sheet, second] })
  vi.mocked(getSheet).mockImplementation(async id => ({ sheet: id === second.id ? second : emptySheet.sheet, columnWidths: {}, cells: [] }))
  const root = await openWorkbook()
  act(() => root.findByProps({ 'data-testid': 'mock-grid' }).props.onChange([[0, 0, '', 'first']], 'edit'))
  await act(async () => { button('Second').props.onClick() })
  expect(root.findAllByProps({ 'data-testid': 'mock-grid' })).toHaveLength(1)
  expect(grid.unmounted).toHaveBeenCalledOnce()
  await act(async () => { button('Delivery summary').props.onClick() })
  expect(getSheet).toHaveBeenCalledTimes(2)
  expect(saveCells).toHaveBeenCalledWith('saved-sheet', [{ rowIdx: 0, colIdx: 0, kind: 'manual', value: 'first' }])
})

test('a background sheet\'s save error shows no banner or Open button on the active tab', async () => {
  const second = { id: 's2', name: 'Second', type: 'blank' as const, order: 1 }
  vi.mocked(listSheets).mockResolvedValue({ sheets: [emptySheet.sheet, second] })
  vi.mocked(getSheet).mockImplementation(async id => ({ sheet: id === second.id ? second : emptySheet.sheet, columnWidths: {}, cells: [] }))
  const request = deferred<SaveCellsResponse>()
  vi.mocked(saveCells).mockImplementationOnce(() => request.promise)
  const root = await openWorkbook()
  act(() => root.findByProps({ 'data-testid': 'mock-grid' }).props.onChange([[0, 0, '', 'first']], 'edit'))
  await act(async () => { button('Second').props.onClick() })
  await act(async () => { request.reject(new Error('Save unavailable')) })
  // the failed save belongs to the first sheet, so the second tab stays clean
  expect(button('Open Delivery summary')).toBeUndefined()
  expect(root.findAllByProps({ role: 'alert' })).toHaveLength(0)
  await act(async () => { button('Delivery summary').props.onClick() })
  expect(root.findAllByProps({ role: 'alert' })[0].children.join(' ')).toContain('Save unavailable')
})

test('SheetBadges shows a capacity sheet\'s sprint beside its type', () => {
  const badges = create(createElement(SheetBadges, {
    sheetType: 'sprint_capacity', sprintText: 'MSD Sprint 3', isChoosing: false,
  }))
  const spans = badges.root.findAllByType('span')
  expect(spans[0].children).toContain('Sprint Capacity Planning')
  expect(spans[1].props['aria-label']).toBe('Sprint: MSD Sprint 3')
  expect(spans[1].props.title).toBe('MSD Sprint 3')
})

test('SheetBadges shows nothing with no sheet open or while choosing', () => {
  const noSheet = create(createElement(SheetBadges, { sheetType: null, sprintText: '', isChoosing: false }))
  expect(noSheet.toJSON()).toBeNull()
  const choosing = create(createElement(SheetBadges, {
    sheetType: 'sprint_capacity', sprintText: 'MSD Sprint 3', isChoosing: true,
  }))
  expect(choosing.toJSON()).toBeNull()
})

/** WorkbookMessages props with nothing to report, so each test sets only its own message. */
const quietMessages = {
  listState: 'ready' as const, listError: '', onRetryList: vi.fn(), sheetStatus: null,
  createError: '', needsReconcile: false, onReconcile: vi.fn(), creating: false, mutating: false,
  deletionErrors: {}, sheets: [emptySheet.sheet], onRetryDelete: vi.fn(),
  exportError: '', onDismissExportError: vi.fn(), formatError: '', onDismissFormatError: vi.fn(),
}

test('WorkbookMessages shows only the sheet status when nothing is wrong', () => {
  const sheetStatus = createElement('p', null, 'All changes saved')
  const messages = create(createElement(WorkbookMessages, { ...quietMessages, sheetStatus }))
  expect(messages.toJSON()).toEqual({ type: 'p', props: {}, children: ['All changes saved'] })
})

test('WorkbookMessages lists each failure with a working button', () => {
  const props = {
    ...quietMessages,
    listState: 'error' as const, listError: 'Network down',
    createError: 'Create failed', needsReconcile: true, mutating: true,
    deletionErrors: { 'saved-sheet': 'Delete failed' },
    exportError: 'Export failed', formatError: 'Format failed',
  }
  const messages = create(createElement(WorkbookMessages, props))
  const alerts = messages.root.findAllByProps({ role: 'alert' }).filter(node => node.type === 'div')
  expect(alerts.map(node => node.children.filter(child => typeof child === 'string').join(''))).toEqual([
    "Couldn't load worksheets: Network down", 'Create failed', 'Delivery summary: Delete failed',
    'Export failed', 'Format failed',
  ])

  const buttons = messages.root.findAllByType('button')
  // a rename or delete is running, so reloading the list and retrying the delete wait
  expect(buttons.find(node => node.children.includes('Reload worksheet list'))?.props.disabled).toBe(true)
  act(() => buttons.find(node => node.children.includes('Retry deletion'))?.props.onClick())
  expect(props.onRetryDelete).toHaveBeenCalledWith('saved-sheet')
  for (const dismiss of buttons.filter(node => node.children.includes('Dismiss'))) act(() => dismiss.props.onClick())
  expect(props.onDismissExportError).toHaveBeenCalledOnce()
  expect(props.onDismissFormatError).toHaveBeenCalledOnce()
})

test('WorkbookMessages shows progress while the list loads or a sheet is created', () => {
  const messages = create(createElement(WorkbookMessages, { ...quietMessages, listState: 'loading', creating: true }))
  const statuses = messages.root.findAllByProps({ role: 'status' }).map(node => node.children.join(''))
  expect(statuses).toEqual(['Loading worksheets…', 'Updating worksheet list…'])
})
