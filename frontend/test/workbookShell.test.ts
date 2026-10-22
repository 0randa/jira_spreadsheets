vi.mock('@atlaskit/modal-dialog', () => ({
  default: () => null, ModalHeader: () => null, ModalTitle: () => null, ModalBody: () => null, ModalFooter: () => null,
}))
import { createElement, forwardRef, useEffect, useImperativeHandle } from 'react'
import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { WorkbookShell } from '@/features/workbook/WorkbookShell'
import { getSheet } from '@/api/sheets'
import { saveCells } from '@/api/cells'
import { refreshSheet } from '@/api/sync'
import { runQuery } from '@/api/queries'
import type { GetSheetResponse, RunQueryResponse, SaveCellsResponse } from '../../shared/api'
import type { CellState } from '@/features/grid/cellState'
import type { SpreadsheetGridHandle } from '@/features/grid/types'

vi.mock('@/api/sheets', () => ({ getSheet: vi.fn() }))
vi.mock('@/api/cells', () => ({ saveCells: vi.fn() }))
vi.mock('@/api/sync', () => ({ refreshSheet: vi.fn() }))
vi.mock('@/api/queries', () => ({ runQuery: vi.fn() }))
vi.mock('@atlaskit/icon/core/add', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/arrow-left', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/download', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/refresh', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/chevron-left', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/chevron-right', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/cross', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/status-error', () => ({ default: () => null }))
vi.mock('@atlaskit/popup/compositional/popup', () => ({ Popup: () => null }))
vi.mock('@atlaskit/popup/compositional/popup-trigger', () => ({ PopupTrigger: () => null }))
vi.mock('@atlaskit/popup/compositional/popup-content', () => ({ PopupContent: () => null }))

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
vi.mock('@/features/toolbar/SpreadsheetToolbar', () => ({
  SpreadsheetToolbar: ({ queryControl }: { queryControl: ReactNode }) =>
    createElement('div', null, queryControl),
}))
vi.mock('@/features/jira-query/CellQueryDialog', () => ({
  CellQueryDialog: ({ onRunJql }: { onRunJql: (jql: string) => Promise<void> }) =>
    createElement('button', { onClick: () => onRunJql('status = Done') }, 'Run raw query'),
}))

const grid = vi.hoisted(() => ({ mounted: vi.fn(), unmounted: vi.fn(), write: vi.fn() }))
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
    useImperativeHandle(ref, () => ({ isReady: () => true, commitEdit: () => {}, writeCell: grid.write }), [])
    return createElement('div', { ...props, 'data-testid': 'mock-grid' })
  }),
}))

let renderer: ReactTestRenderer | undefined
const emptySheet: GetSheetResponse = { sheet: { id: 'saved-sheet', name: 'Delivery summary' }, cells: [] }

beforeEach(() => {
  vi.clearAllMocks()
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
  expect(button('Export').props.onClick).toBeUndefined()
  expect(button('Refresh').props.disabled).toBe(false)
  expect(button('Delivery summary').props['aria-current']).toBe('page')
  expect(root.findByProps({ id: 'worksheet-content' }).findAllByType('h2')).toHaveLength(0)
  const originalData = root.findByProps({ 'data-testid': 'mock-grid' }).props.data

  act(() => button('Add worksheet').props.onClick())
  expect(button('Refresh').props.disabled).toBe(true)
  for (const name of ['Blank Grid', 'From Jira', 'Sprint Capacity Planning', 'Import CSV']) {
    act(() => button(name).props.onClick())
    expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Not yet available')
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
    { rowIdx: 2, colIdx: 1, kind: 'jql', value: { jql: 'status = Done', metric: 'count' } },
  ])
  expect(grid.unmounted).not.toHaveBeenCalled()
})

test('refresh completes under the chooser without reloading the sheet', async () => {
  vi.mocked(getSheet).mockResolvedValue({ ...emptySheet, cells: [{
    sheetId: 'saved-sheet', rowIdx: 0, colIdx: 0, kind: 'jql', value: { jql: '', metric: 'count' },
    isBold: false, isItalic: false, fontSize: null, fontColor: null, updatedAt: '', updatedBy: null,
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

test('Refresh is hidden until the saved worksheet has loaded', async () => {
  const request = deferred<GetSheetResponse>()
  vi.mocked(getSheet).mockReturnValue(request.promise)
  const root = await openWorkbook()
  expect(root.findByType('header').findByType('h2').children).toEqual(['Spreadsheets'])
  expect(root.findByType('header').findAllByType('button')).toHaveLength(0)
  await act(async () => { request.resolve(emptySheet) })
  expect(root.findByType('header').findAllByType('button')).toEqual([button('Refresh'), button('Export')])
  expect(button('Export').props.onClick).toBeUndefined()
  expect(button('Refresh').props.disabled).toBe(false)
})
