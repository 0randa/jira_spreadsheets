import { createElement, forwardRef, useEffect, useImperativeHandle } from 'react'
import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '@/app/App'
import type { SpreadsheetGridHandle } from '@/features/grid/types'
import { listSheets, createSheet, getSheet, renameSheet, deleteSheet } from '@/api/sheets'
import { saveCells } from '@/api/cells'
import type { GetSheetResponse } from '../../shared/api'
import { PopupContent } from '@atlaskit/popup/compositional/popup-content'

vi.mock('@/api/sheets', () => ({ listSheets: vi.fn(), createSheet: vi.fn(), getSheet: vi.fn(), renameSheet: vi.fn(), deleteSheet: vi.fn() , markSheetSeen: vi.fn(async () => ({ ok: true as const })) }))
vi.mock('@/api/cells', () => ({ saveCells: vi.fn() }))
vi.mock('@/api/sync', () => ({ refreshSheet: vi.fn(async () => ({ results: [] })) }))
// Query execution has dedicated connected tests; keep this suite on worksheet interactions.
// the sprint picker's Select loads compiled CSS that Node can't import
vi.mock('@atlaskit/select', () => ({ default: () => null }))
vi.mock('@/features/jira-query/CellQueryDialog', () => ({ CellQueryDialog: () => null }))
// the formula bar has its own text box, which would clash with the tab rename box these tests look for
vi.mock('@/features/toolbar/FormulaBar', () => ({ FormulaBar: () => null }))
vi.mock('@atlaskit/button/default/button', () => ({
  default: forwardRef<HTMLButtonElement, {
    children?: ReactNode; onClick?: () => void; onDoubleClick?: () => void; isDisabled?: boolean; 'aria-label'?: string
    'aria-current'?: string; form?: string; type?: string
  }>((props, ref) => createElement('button', {
    ref, onClick: props.onClick, onDoubleClick: props.onDoubleClick, disabled: props.isDisabled, form: props.form, type: props.type,
    'aria-label': props['aria-label'], 'aria-current': props['aria-current'],
  }, props.children)),
}))
vi.mock('@atlaskit/button/icon/button', () => ({
  default: ({ label, onClick }: { label: string; onClick: () => void }) =>
    createElement('button', { onClick, 'aria-label': label }, label),
}))
// Model the public modal callbacks here; real portal/focus behaviour is checked in Chrome.
vi.mock('@atlaskit/modal-dialog', () => ({
  default: ({ children, onClose, shouldCloseOnOverlayClick, testId }: {
    children: ReactNode; onClose: () => void; shouldCloseOnOverlayClick: boolean; testId: string
  }) => createElement('section', {
    role: 'dialog', 'data-testid': testId, 'data-close-on-overlay': shouldCloseOnOverlayClick,
    onKeyDown: (event: { key: string }) => { if (event.key === 'Escape') onClose() },
  }, children),
  ModalHeader: ({ children }: { children: ReactNode }) => createElement('header', null, children),
  ModalTitle: ({ children }: { children: ReactNode }) => createElement('h1', null, children),
  ModalBody: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  ModalFooter: ({ children }: { children: ReactNode }) => createElement('footer', null, children),
}))
vi.mock('@atlaskit/popup/compositional/popup', () => ({
  Popup: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
vi.mock('@atlaskit/popup/compositional/popup-trigger', () => ({
  PopupTrigger: ({ children }: { children: (props: object) => ReactNode }) => children({}),
}))
vi.mock('@atlaskit/popup/compositional/popup-content', () => ({
  PopupContent: ({ children }: { children: () => ReactNode }) => children(),
}))
vi.mock('@atlaskit/primitives', () => ({
  xcss: (styles: unknown) => styles,
  Pressable: ({ children, onClick, 'aria-label': label }: {
    children: ReactNode; onClick: () => void; 'aria-label': string
  }) => createElement('button', { onClick, 'aria-label': label }, children),
}))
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
vi.mock('@atlaskit/icon/core/status-error', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/undo', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/redo', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/copy', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/clipboard', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/text-bold', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/text-italic', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/filter', () => ({ default: () => null }))
vi.mock('@atlaskit/textfield', () => ({
  default: forwardRef<HTMLInputElement, Record<string, unknown>>((props, ref) => createElement('input', { ...props, ref })),
}))
vi.mock('@/features/toolbar/SpreadsheetToolbar', () => ({
  SpreadsheetToolbar: ({ queryControl }: { queryControl: ReactNode }) =>
    createElement('div', null, queryControl),
}))

const grid = vi.hoisted(() => ({ active: 0, maximum: 0, pendingEdit: null as (() => void) | null }))
vi.mock('@/features/grid/SpreadsheetGrid', () => ({
  SpreadsheetGrid: forwardRef<SpreadsheetGridHandle, Record<string, unknown>>((props, ref) => {
    useEffect(() => {
      grid.active++
      grid.maximum = Math.max(grid.maximum, grid.active)
      return () => { grid.active-- }
    }, [])
    useImperativeHandle(ref, () => ({
      isReady: () => true,
      writeCell: () => {},
      getData: () => [],
      commitEdit: () => {
        grid.pendingEdit?.()
        grid.pendingEdit = null
      },
      copy: () => {},
      paste: async () => {},
      undo: () => {},
      redo: () => {},
      getSelectedRanges: () => [],
    }), [])
    return createElement('div', { ...props, 'data-testid': 'worksheet-grid' })
  }),
}))

let renderer: ReactTestRenderer | undefined
// Persisted response fixtures survive remounts; only the external API is mocked.
const stored = new Map<string, GetSheetResponse>()
let nextNumber: number
beforeEach(() => {
  vi.clearAllMocks()
  stored.clear()
  nextNumber = 1
  vi.mocked(listSheets).mockImplementation(async () => ({ sheets: [...stored.values()].map(({ sheet }) => ({ ...sheet })) }))
  vi.mocked(createSheet).mockImplementation(async () => {
    const number = nextNumber++
    const sheet = { id: `s${number}`, name: `Sheet ${number}`, type: 'blank' as const, order: number - 1 }
    stored.set(sheet.id, { sheet, columnWidths: {}, cells: [] })
    return { sheet: { ...sheet } }
  })
  vi.mocked(getSheet).mockImplementation(async id => structuredClone(stored.get(id)!))
  vi.mocked(renameSheet).mockImplementation(async ({ sheetId: id, name }) => {
    if ([...stored.values()].some(({ sheet }) => sheet.id !== id && sheet.name.toLowerCase() === name.trim().toLowerCase())) {
      return { error: { code: 'NAME_CONFLICT', message: `A sheet with the name ‘${name.trim()}’ already exists. Please enter another name.` } }
    }
    const entry = stored.get(id)!
    entry.sheet = { ...entry.sheet, name: name.trim() }
    return { sheet: { ...entry.sheet } }
  })
  vi.mocked(deleteSheet).mockImplementation(async id => {
    stored.delete(id)
    return { deletedSheetId: id }
  })
  vi.mocked(saveCells).mockImplementation(async (id, inputs) => {
    const entry = stored.get(id)!
    for (const input of inputs) {
      // the grid doesn't send style-only saves yet
      if (input.kind === undefined) continue
      entry.cells = entry.cells.filter(cell => cell.rowIdx !== input.rowIdx || cell.colIdx !== input.colIdx)
      const content = input.kind === 'jql' ? { ...input, result: null, syncedAt: null } : input
      entry.cells.push({ ...content, sheetId: id, isBold: false, isItalic: false, fontSize: null, fontColor: null, isStrikethrough: false, fillColor: null, hAlign: null, fontFamily: null, borders: null, updatedBy: null, updatedAt: '' })
    }
    return { results: inputs.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true })) }
  })
  grid.active = 0
  grid.maximum = 0
  grid.pendingEdit = null
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
})
afterEach(() => {
  if (renderer) act(() => renderer?.unmount())
  renderer = undefined
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function open() {
  await act(async () => { renderer = create(createElement(App)) })
  return renderer!.root
}
function button(label: string) {
  const result = renderer!.root.findAllByType('button').find(node =>
    node.props['aria-label'] === label || node.children.includes(label))
  if (!result) throw new Error(`Missing button: ${label}`)
  return result
}
async function click(label: string) { await act(async () => { await button(label).props.onClick() }) }
function currentGrid() { return renderer!.root.findByProps({ 'data-testid': 'worksheet-grid' }) }
async function edit(value: string) {
  const props = currentGrid().props
  await act(async () => {
    const previous = props.data[0][0]
    props.data[0][0] = value
    props.onChange([[0, 0, previous, value]], 'edit')
  })
}
async function addSheet() { await click('Add worksheet'); await click('Blank Grid') }
async function actions(name: string, action: string) { await click(`Actions for ${name}`); await click(action) }

test('independent values survive switching and the chooser with only one mounted grid', async () => {
  const root = await open()
  expect(root.findByType('header').findByType('h2').children).toEqual(['Spreadsheets'])
  expect(root.findByType('header').findAllByType('button')).toHaveLength(0)
  expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Start your spreadsheet')
  expect(grid.active).toBe(0)
  expect(root.findAllByProps({ 'aria-label': 'Worksheets' })).toHaveLength(0)
  for (const name of ['Sprint Capacity Planning']) {
    await click(name)
    expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Choose a sprint')
    await click('Back')
    expect(grid.active).toBe(0)
  }
  await click('Blank Grid')
  expect(root.findByType('header').findAllByType('button')).toEqual([button('Refresh'), button('Export')])
  expect(button('Export').props.onClick).toBeTypeOf('function')
  expect(button('Refresh').props.disabled).toBe(false)
  const firstData = currentGrid().props.data
  await edit('First sheet')
  await addSheet()
  expect(currentGrid().props.data).not.toBe(firstData)
  expect(currentGrid().props.data[0]).not.toBe(firstData[0])
  expect(currentGrid().props.data[0][0]).toBe('')
  await edit('Second sheet')
  const second = currentGrid().props
  grid.pendingEdit = () => {
    second.data[0][1] = 'Last typed value'
    second.onChange([[0, 1, '', 'Last typed value']], 'edit')
  }
  await click('Sheet 1')
  expect(currentGrid().props.data[0][0]).toBe('First sheet')
  await click('Sheet 2')
  expect(currentGrid().props.data[0].slice(0, 2)).toEqual(['Second sheet', 'Last typed value'])
  await click('Add worksheet')
  expect(grid.active).toBe(1)
  await click('Back')
  expect(currentGrid().props.data[0][0]).toBe('Second sheet')
  expect(grid.active).toBe(1)
  expect(grid.maximum).toBe(1)
})

test('menu rename uses the inline field and preserves validation, cancellation and worksheet targeting', async () => {
  const root = await open()
  await click('Blank Grid')
  await edit('Keep first')
  await addSheet()
  await edit('Keep second')
  await actions('Sheet 1', 'Rename')
  expect(root.findByProps({ 'aria-label': 'Worksheets' }).findByType('input').props.value).toBe('Sheet 1')
  expect(root.findAllByType('form')).toHaveLength(0)
  expect(root.findAllByType(PopupContent)).toHaveLength(0)
  expect(root.findAllByProps({ 'aria-label': 'Actions for Sheet 1' })).toHaveLength(0)
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  typeTabName('Discard this')
  await pressTabKey('Escape')
  expect(button('Sheet 1')).toBeDefined()
  await actions('Sheet 1', 'Rename')
  const rename = async (name: string) => {
    typeTabName(name)
    await act(async () => root.findByType('input').props.onBlur())
  }
  await rename('  ')
  expect(button('Sheet 1')).toBeDefined()
  expect(root.findAllByType('input')).toHaveLength(0)
  await actions('Sheet 1', 'Rename')
  await rename('sheet 2')
  expect(root.findByProps({ 'data-testid': 'worksheet-rename-conflict' }).findByType('p').children).toEqual([`A sheet with the name ‘${root.findByType('input').props.value.trim()}’ already exists. Please enter another name.`])
  await click('OK')
  await rename('  Planning  ')
  expect(button('Planning')).toBeDefined()
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  await click('Planning')
  expect(currentGrid().props.data[0][0]).toBe('Keep first')
  await actions('Planning', 'Delete')
  await click('Cancel')
  expect(button('Planning')).toBeDefined()
  await actions('Planning', 'Delete')
  await click('Delete')
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  expect(currentGrid().props.data[0][0]).toBe('Keep second')
  await actions('Sheet 2', 'Delete')
  await click('Delete')
  expect(grid.active).toBe(0)
  expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Start your spreadsheet')
  expect(root.findAllByProps({ 'aria-label': 'Worksheets' })).toHaveLength(0)
  expect(root.findByType('header').findAllByType('button')).toHaveLength(0)
})

test('inactive worksheet menu lists Delete then Rename without selecting or changing its sheet', async () => {
  const root = await open()
  await click('Blank Grid')
  await edit('First worksheet')
  await addSheet()
  await edit('Second worksheet')
  await click('Actions for Sheet 1')
  const menu = root.find(node => node.type === 'div' && node.props['aria-label'] === 'Actions for Sheet 1')
  expect(menu.findAllByType('button').map(node => node.children.join(''))).toEqual(['Delete', 'Rename'])
  expect(menu.findAll(node => typeof node.type === 'string' && /^h[1-6]$/.test(node.type))).toHaveLength(0)
  expect(button('Actions for Sheet 1').props.onDoubleClick).toBeUndefined()
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  expect(currentGrid().props.data[0][0]).toBe('Second worksheet')
  const popup = root.findByType(PopupContent)
  expect(popup?.props.placement).toBe('top-end')
  // Atlaskit invokes onClose for outside clicks and Escape; dismissal has no worksheet action.
  act(() => popup!.props.onClose())
  expect(root.findAll(node => node.type === 'div' && node.props['aria-label'] === 'Actions for Sheet 1')).toHaveLength(0)
  expect(root.findAllByType('input')).toHaveLength(0)
  expect(root.findAllByType('button').some(node => node.children.includes('Cancel'))).toBe(false)
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  expect(currentGrid().props.data[0][0]).toBe('Second worksheet')
  await click('Actions for Sheet 1')
  await click('Delete')
  expect(root.findAll(node => node.type === 'div' && node.props['aria-label'] === 'Actions for Sheet 1')).toHaveLength(0)
  // The first Delete only opens confirmation, and Cancel preserves both worksheets.
  expect(button('Sheet 1')).toBeDefined()
  await click('Cancel')
  await click('Sheet 1')
  expect(currentGrid().props.data[0][0]).toBe('First worksheet')
})

async function doubleClickTab(name: string) {
  // Browser dblclick follows two ordinary clicks, including normal tab selection.
  await click(name)
  await click(name)
  await act(async () => button(name).props.onDoubleClick())
}

test('delete confirmation names its target; Cancel, close and Escape preserve both sheets until confirmation', async () => {
  const root = await open()
  await click('Blank Grid')
  await edit('First worksheet data')
  await addSheet()
  await edit('Second worksheet data')
  for (const dismissal of ['Cancel', 'Close delete confirmation', 'Escape']) {
    await actions('Sheet 1', 'Delete')
    const dialog = root.findByProps({ 'data-testid': 'worksheet-delete' })
    expect(dialog.props['data-testid']).toBe('worksheet-delete')
    expect(dialog.props['data-close-on-overlay']).toBe(false)
    expect(dialog.findByType('h1').children.join('')).toBe('Delete Sheet 1?')
    expect(dialog.findAllByType('p').map(node => node.children.join(''))).toEqual([
      'Are you sure you want to delete this sheet?',
      'This permanently deletes the sheet and its data and cannot be undone.',
    ])
    expect(dialog.findAllByType('button').map(node => node.props['aria-label'] || node.children.join('')))
      .toEqual(['Close delete confirmation', 'Cancel', 'Delete'])
    expect(button('Sheet 1')).toBeDefined()
    expect(button('Sheet 2').props['aria-current']).toBe('page')
    if (dismissal === 'Escape') {
      act(() => dialog.props.onKeyDown({ key: 'Escape' }))
    } else await click(dismissal)
    expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(0)
    expect(currentGrid().props.data[0][0]).toBe('Second worksheet data')
    await click('Sheet 1')
    expect(currentGrid().props.data[0][0]).toBe('First worksheet data')
    await click('Sheet 2')
  }
  await actions('Sheet 1', 'Delete')
  await click('Delete')
  expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(0)
  expect(root.findAllByType('button').some(node => node.children.includes('Sheet 1'))).toBe(false)
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  expect(currentGrid().props.data[0][0]).toBe('Second worksheet data')
})
function typeTabName(name: string) {
  act(() => renderer!.root.findByType('input').props.onChange({ currentTarget: { value: name } }))
}
async function pressTabKey(key: string, isComposing = false) {
  await act(async () => renderer!.root.findByType('input').props.onKeyDown({
    key, nativeEvent: { isComposing }, preventDefault: () => {}, stopPropagation: () => {},
  }))
}

test('double-click edits the tab itself; blur saves and Escape cancels without changing worksheet data', async () => {
  const root = await open()
  await click('Blank Grid')
  await edit('First worksheet')
  await addSheet()
  await edit('Second worksheet')
  await doubleClickTab('Sheet 2')
  expect(root.findByProps({ 'aria-label': 'Worksheets' }).findByType('input').props.value).toBe('Sheet 2')
  expect(root.findAllByProps({ 'aria-label': 'Actions for Sheet 2' })).toHaveLength(0)
  expect(button('Actions for Sheet 1')).toBeDefined()
  expect(root.findAllByType('form')).toHaveLength(0)
  typeTabName('Discard this rename')
  const cancelledInput = root.findByType('input').props
  await pressTabKey('Escape')
  act(() => cancelledInput.onBlur())
  expect(root.findAllByType('input')).toHaveLength(0)
  expect(button('Sheet 2')).toBeDefined()
  expect(button('Actions for Sheet 2')).toBeDefined()
  expect(currentGrid().props.data[0][0]).toBe('Second worksheet')

  await doubleClickTab('Sheet 1')
  expect(root.findByType('input').props.value).toBe('Sheet 1')
  typeTabName('  Planning  ')
  await act(async () => root.findByType('input').props.onBlur())
  expect(root.findAllByType('input')).toHaveLength(0)
  expect(button('Planning').props['aria-current']).toBe('page')
  expect(button('Actions for Planning')).toBeDefined()
  expect(currentGrid().props.data[0][0]).toBe('First worksheet')
  await click('Sheet 2')
  expect(currentGrid().props.data[0][0]).toBe('Second worksheet')
  await click('Planning')
  expect(currentGrid().props.data[0][0]).toBe('First worksheet')
})

test.each([
  ['', 'blur'], ['  \t ', 'blur'], ['', 'Enter'], ['  \t ', 'Enter'],
])('empty inline rename %j restores the original name on %s', async (name, finish) => {
  const root = await open()
  await click('Blank Grid')
  await edit('Keep this cell')
  await doubleClickTab('Sheet 1')
  typeTabName('Original name')
  await pressTabKey('Enter')
  await doubleClickTab('Original name')
  typeTabName(name)
  const input = root.findByType('input').props
  if (finish === 'Enter') await pressTabKey('Enter')
  await act(async () => input.onBlur())
  expect(root.findAllByType('input')).toHaveLength(0)
  expect(root.findAllByProps({ role: 'alert' })).toHaveLength(0)
  expect(button('Original name').props['aria-current']).toBe('page')
  expect(button('Actions for Original name')).toBeDefined()
  expect(currentGrid().props.data[0][0]).toBe('Keep this cell')
})

test.each(['OK', 'Close rename conflict', 'Escape', 'Enter'])('duplicate rename dialog dismisses via %s and allows correction without losing data', async dismissal => {
  const root = await open()
  await click('Blank Grid')
  await edit('First data')
  await addSheet()
  await edit('Second data')
  await doubleClickTab('Sheet 2')
  typeTabName('  sHeEt 1  ')
  await pressTabKey('Enter')
  const dialog = root.findByProps({ 'data-testid': 'worksheet-rename-conflict' })
  expect(dialog.findByType('h1').children).toEqual(['There was a problem'])
  expect(dialog.findByType('p').children).toEqual(['A sheet with the name ‘sHeEt 1’ already exists. Please enter another name.'])
  expect(root.findByType('input').props['aria-label']).toBe('Rename Sheet 2')
  expect(currentGrid().props.data[0][0]).toBe('Second data')
  // Moving focus into the dialog blurs the input; this must not reopen or duplicate it.
  await act(async () => root.findByType('input').props.onBlur())
  expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(1)
  if (dismissal === 'Escape') {
    act(() => dialog.props.onKeyDown({ key: 'Escape' }))
  } else if (dismissal === 'Enter') {
    const preventDefault = vi.fn()
    act(() => dialog.findByType('p').props.onKeyDown({ key: 'Enter', preventDefault }))
    expect(preventDefault).toHaveBeenCalledOnce()
  } else await click(dismissal)
  expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(0)
  expect(root.findByType('input').props.value).toBe('  sHeEt 1  ')
  typeTabName('Planning')
  await pressTabKey('Enter')
  expect(button('Planning').props['aria-current']).toBe('page')
  expect(currentGrid().props.data[0][0]).toBe('Second data')
  await click('Sheet 1')
  expect(currentGrid().props.data[0][0]).toBe('First data')
  // Keeping the original sheet's own name is valid.
  await doubleClickTab('Sheet 1')
  typeTabName('  Sheet 1  ')
  await pressTabKey('Enter')
  expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(0)
  expect(button('Sheet 1')).toBeDefined()
})

test('inline rename validates duplicates on blur and Enter, and does not submit during IME composition', async () => {
  const root = await open()
  await click('Blank Grid')
  await addSheet()
  await doubleClickTab('Sheet 2')
  typeTabName('sheet 1')
  await act(async () => root.findByType('input').props.onBlur())
  expect(root.findByProps({ 'data-testid': 'worksheet-rename-conflict' }).findByType('p').children).toEqual([`A sheet with the name ‘${root.findByType('input').props.value.trim()}’ already exists. Please enter another name.`])
  expect(root.findByType('input').props.isInvalid).toBe(true)
  await click('OK')
  typeTabName('sheet 1')
  await pressTabKey('Enter')
  expect(root.findByProps({ 'data-testid': 'worksheet-rename-conflict' }).findByType('p').children).toEqual([`A sheet with the name ‘${root.findByType('input').props.value.trim()}’ already exists. Please enter another name.`])
  await click('OK')
  typeTabName('Delivery')
  await pressTabKey('Enter', true)
  expect(root.findAllByType('input')).toHaveLength(1)
  const committedInput = root.findByType('input').props
  await pressTabKey('Enter')
  await act(async () => committedInput.onBlur())
  expect(root.findAllByType('input')).toHaveLength(0)
  expect(button('Delivery').props['aria-current']).toBe('page')
  expect(button('Sheet 1')).toBeDefined()
})

test('deletion preserves the inactive selection and uses right then left neighbours', async () => {
  await open()
  await click('Blank Grid')
  await addSheet()
  await addSheet()
  await actions('Sheet 1', 'Delete')
  await click('Delete')
  expect(button('Sheet 3').props['aria-current']).toBe('page')
  await addSheet()
  await click('Sheet 3')
  await actions('Sheet 3', 'Delete')
  await click('Delete')
  expect(button('Sheet 4').props['aria-current']).toBe('page')
  await actions('Sheet 4', 'Delete')
  await click('Delete')
  expect(button('Sheet 2').props['aria-current']).toBe('page')
})

test('remounting the application reloads saved worksheets and values', async () => {
  await open()
  await click('Blank Grid')
  await edit('Persisted')
  await act(async () => renderer!.unmount())
  await open()
  expect(button('Sheet 1').props['aria-current']).toBe('page')
  expect(currentGrid().props.data[0][0]).toBe('Persisted')
  expect(createSheet).toHaveBeenCalledOnce()
  expect(listSheets).toHaveBeenCalledTimes(2)
})

test.each([true, false])('application startup loads saved worksheets with DEV=%s', async development => {
  vi.stubEnv('DEV', development)
  stored.set('existing', { sheet: { id: 'existing', name: 'Saved worksheet', type: 'blank', order: 0 }, columnWidths: {}, cells: [] })
  await open()
  expect(listSheets).toHaveBeenCalledOnce()
  expect(getSheet).toHaveBeenCalledWith('existing')
  expect(button('Saved worksheet').props['aria-current']).toBe('page')
  expect(createSheet).not.toHaveBeenCalled()
  expect(grid.active).toBe(1)
})

test('worksheet selection survives switching and repeated grid notifications', async () => {
  await open()
  await click('Blank Grid')
  const selection = { rowIdx: 2, colIdx: 3 }
  act(() => currentGrid().props.onSelection(selection))
  const retained = currentGrid().props.selectedCell
  for (let i = 0; i < 5; i++) {
    act(() => currentGrid().props.onSelection({ ...selection }))
    expect(currentGrid().props.selectedCell).toBe(retained)
  }
  await addSheet()
  expect(currentGrid().props.selectedCell).toEqual({ rowIdx: 0, colIdx: 0 })
  await click('Sheet 1')
  expect(currentGrid().props.selectedCell).toEqual(selection)
  expect(grid.maximum).toBe(1)
})
