import { createElement, forwardRef, useEffect, useImperativeHandle } from 'react'
import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import PreviewWorkbook from '@/features/workbook/PreviewWorkbook'
import type { SpreadsheetGridHandle } from '@/features/grid/types'
import { loadInvoke } from '@/api/bridge'
import { PopupContent } from '@atlaskit/popup/compositional/popup-content'
import { usePreviewWorkbook } from '@/features/workbook/usePreviewWorkbook'

vi.mock('@/api/bridge', () => ({ loadInvoke: vi.fn(() => { throw new Error('Unexpected Forge data request') }) }))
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
vi.mock('@atlaskit/icon/core/add', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/arrow-left', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/download', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/refresh', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/chevron-left', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/chevron-right', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/cross', () => ({ default: () => null }))
vi.mock('@atlaskit/icon/core/status-error', () => ({ default: () => null }))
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
      isReady: () => true, writeCell: () => {},
      commitEdit: () => { grid.pendingEdit?.(); grid.pendingEdit = null },
    }), [])
    return createElement('div', { ...props, 'data-testid': 'preview-grid' })
  }),
}))

let renderer: ReactTestRenderer | undefined
beforeEach(() => {
  vi.clearAllMocks()
  grid.active = 0
  grid.maximum = 0
  grid.pendingEdit = null
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
})
afterEach(() => {
  if (renderer) act(() => renderer?.unmount())
  renderer = undefined
  expect(loadInvoke).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function open() {
  act(() => { renderer = create(createElement(PreviewWorkbook)) })
  return renderer!.root
}
function button(label: string) {
  const result = renderer!.root.findAllByType('button').find(node =>
    node.props['aria-label'] === label || node.children.includes(label))
  if (!result) throw new Error(`Missing button: ${label}`)
  return result
}
function click(label: string) { act(() => button(label).props.onClick()) }
function currentGrid() { return renderer!.root.findByProps({ 'data-testid': 'preview-grid' }) }
function edit(value: string) {
  const props = currentGrid().props
  act(() => {
    const previous = props.data[0][0]
    props.data[0][0] = value
    props.onChange([[0, 0, previous, value]], 'edit')
  })
}
function addSheet() { click('Add worksheet'); click('Blank Grid') }
function actions(name: string, action: string) { click(`Actions for ${name}`); click(action) }

test('repeated grid selection notifications do not update workspace state', () => {
  let workbook!: ReturnType<typeof usePreviewWorkbook>
  function Harness() {
    workbook = usePreviewWorkbook()
    return null
  }
  act(() => { renderer = create(createElement(Harness)) })
  act(() => workbook.createBlank())
  const firstId = workbook.activeId!
  act(() => workbook.selectCell(firstId, { rowIdx: 2, colIdx: 3 }))
  const selectedSheets = workbook.sheets
  for (let i = 0; i < 5; i++) {
    act(() => workbook.selectCell(firstId, { rowIdx: 2, colIdx: 3 }))
    expect(workbook.sheets).toBe(selectedSheets)
  }
  act(() => workbook.selectCell(firstId, { rowIdx: 2, colIdx: 4 }))
  expect(workbook.activeSheet?.selection).toEqual({ rowIdx: 2, colIdx: 4 })
  act(() => workbook.selectCell(firstId, { rowIdx: 3, colIdx: 4 }))
  expect(workbook.activeSheet?.selection).toEqual({ rowIdx: 3, colIdx: 4 })
  act(() => workbook.createBlank())
  expect(workbook.activeSheet?.selection).toBeNull()
  act(() => workbook.selectSheet(firstId))
  expect(workbook.activeSheet?.selection).toEqual({ rowIdx: 3, colIdx: 4 })
  const sheets = workbook.sheets
  act(() => workbook.selectCell('removed-sheet', { rowIdx: 0, colIdx: 0 }))
  expect(workbook.sheets).toBe(sheets)
})

test('independent values survive switching and the chooser with only one mounted grid', () => {
  const root = open()
  expect(root.findByType('header').findByType('h2').children).toEqual(['Spreadsheets'])
  expect(root.findByType('header').findAllByType('button')).toHaveLength(0)
  expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Start your spreadsheet')
  expect(grid.active).toBe(0)
  expect(root.findAllByProps({ 'aria-label': 'Worksheets' })).toHaveLength(0)
  for (const name of ['From Jira', 'Sprint Capacity Planning', 'Import CSV']) {
    click(name)
    expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Not yet available')
    click('Back')
    expect(grid.active).toBe(0)
  }
  click('Blank Grid')
  expect(root.findByType('header').findAllByType('button')).toEqual([button('Refresh'), button('Export')])
  expect(button('Export').props.onClick).toBeUndefined()
  expect(button('Refresh').props.disabled).toBe(true)
  const firstData = currentGrid().props.data
  edit('First sheet')
  addSheet()
  expect(currentGrid().props.data).not.toBe(firstData)
  expect(currentGrid().props.data[0]).not.toBe(firstData[0])
  expect(currentGrid().props.data[0][0]).toBe('')
  edit('Second sheet')
  const second = currentGrid().props
  grid.pendingEdit = () => {
    second.data[0][1] = 'Last typed value'
    second.onChange([[0, 1, '', 'Last typed value']], 'edit')
  }
  click('Sheet 1')
  expect(currentGrid().props.data[0][0]).toBe('First sheet')
  click('Sheet 2')
  expect(currentGrid().props.data[0].slice(0, 2)).toEqual(['Second sheet', 'Last typed value'])
  click('Add worksheet')
  expect(grid.active).toBe(0)
  click('Back')
  expect(currentGrid().props.data[0][0]).toBe('Second sheet')
  expect(grid.active).toBe(1)
  expect(grid.maximum).toBe(1)
})

test('menu rename uses the inline field and preserves validation, cancellation and worksheet targeting', () => {
  const root = open()
  click('Blank Grid')
  edit('Keep first')
  addSheet()
  edit('Keep second')
  actions('Sheet 1', 'Rename')
  expect(root.findByProps({ 'aria-label': 'Worksheets' }).findByType('input').props.value).toBe('Sheet 1')
  expect(root.findAllByType('form')).toHaveLength(0)
  expect(root.findAllByType(PopupContent)).toHaveLength(0)
  expect(root.findAllByProps({ 'aria-label': 'Actions for Sheet 1' })).toHaveLength(0)
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  typeTabName('Discard this')
  pressTabKey('Escape')
  expect(button('Sheet 1')).toBeDefined()
  actions('Sheet 1', 'Rename')
  const rename = (name: string) => {
    typeTabName(name)
    act(() => root.findByType('input').props.onBlur())
  }
  rename('  ')
  expect(button('Sheet 1')).toBeDefined()
  expect(root.findAllByType('input')).toHaveLength(0)
  actions('Sheet 1', 'Rename')
  rename('sheet 2')
  expect(root.findByProps({ 'data-testid': 'worksheet-rename-conflict' }).findByType('p').children).toEqual([`A sheet with the name ‘${root.findByType('input').props.value.trim()}’ already exists. Please enter another name.`])
  click('OK')
  rename('  Planning  ')
  expect(button('Planning')).toBeDefined()
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  click('Planning')
  expect(currentGrid().props.data[0][0]).toBe('Keep first')
  actions('Planning', 'Delete')
  click('Cancel')
  expect(button('Planning')).toBeDefined()
  actions('Planning', 'Delete')
  click('Delete')
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  expect(currentGrid().props.data[0][0]).toBe('Keep second')
  actions('Sheet 2', 'Delete')
  click('Delete')
  expect(grid.active).toBe(0)
  expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Start your spreadsheet')
  expect(root.findAllByProps({ 'aria-label': 'Worksheets' })).toHaveLength(0)
  expect(root.findByType('header').findAllByType('button')).toHaveLength(0)
})

test('inactive worksheet menu lists Delete then Rename without selecting or changing its sheet', () => {
  const root = open()
  click('Blank Grid')
  edit('First worksheet')
  addSheet()
  edit('Second worksheet')
  click('Actions for Sheet 1')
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
  click('Actions for Sheet 1')
  click('Delete')
  expect(root.findAll(node => node.type === 'div' && node.props['aria-label'] === 'Actions for Sheet 1')).toHaveLength(0)
  // The first Delete only opens confirmation, and Cancel preserves both worksheets.
  expect(button('Sheet 1')).toBeDefined()
  click('Cancel')
  click('Sheet 1')
  expect(currentGrid().props.data[0][0]).toBe('First worksheet')
})

function doubleClickTab(name: string) {
  // Browser dblclick follows two ordinary clicks, including normal tab selection.
  click(name)
  click(name)
  act(() => button(name).props.onDoubleClick())
}

test('delete confirmation names its target; Cancel, close and Escape preserve both sheets until confirmation', () => {
  const root = open()
  click('Blank Grid')
  edit('First worksheet data')
  addSheet()
  edit('Second worksheet data')
  for (const dismissal of ['Cancel', 'Close delete confirmation', 'Escape']) {
    actions('Sheet 1', 'Delete')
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
    } else click(dismissal)
    expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(0)
    expect(currentGrid().props.data[0][0]).toBe('Second worksheet data')
    click('Sheet 1')
    expect(currentGrid().props.data[0][0]).toBe('First worksheet data')
    click('Sheet 2')
  }
  actions('Sheet 1', 'Delete')
  click('Delete')
  expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(0)
  expect(root.findAllByType('button').some(node => node.children.includes('Sheet 1'))).toBe(false)
  expect(button('Sheet 2').props['aria-current']).toBe('page')
  expect(currentGrid().props.data[0][0]).toBe('Second worksheet data')
})
function typeTabName(name: string) {
  act(() => renderer!.root.findByType('input').props.onChange({ currentTarget: { value: name } }))
}
function pressTabKey(key: string, isComposing = false) {
  act(() => renderer!.root.findByType('input').props.onKeyDown({
    key, nativeEvent: { isComposing }, preventDefault: () => {}, stopPropagation: () => {},
  }))
}

test('double-click edits the tab itself; blur saves and Escape cancels without changing worksheet data', () => {
  const root = open()
  click('Blank Grid')
  edit('First worksheet')
  addSheet()
  edit('Second worksheet')
  doubleClickTab('Sheet 2')
  expect(root.findByProps({ 'aria-label': 'Worksheets' }).findByType('input').props.value).toBe('Sheet 2')
  expect(root.findAllByProps({ 'aria-label': 'Actions for Sheet 2' })).toHaveLength(0)
  expect(button('Actions for Sheet 1')).toBeDefined()
  expect(root.findAllByType('form')).toHaveLength(0)
  typeTabName('Discard this rename')
  const cancelledInput = root.findByType('input').props
  pressTabKey('Escape')
  act(() => cancelledInput.onBlur())
  expect(root.findAllByType('input')).toHaveLength(0)
  expect(button('Sheet 2')).toBeDefined()
  expect(button('Actions for Sheet 2')).toBeDefined()
  expect(currentGrid().props.data[0][0]).toBe('Second worksheet')

  doubleClickTab('Sheet 1')
  expect(root.findByType('input').props.value).toBe('Sheet 1')
  typeTabName('  Planning  ')
  act(() => root.findByType('input').props.onBlur())
  expect(root.findAllByType('input')).toHaveLength(0)
  expect(button('Planning').props['aria-current']).toBe('page')
  expect(button('Actions for Planning')).toBeDefined()
  expect(currentGrid().props.data[0][0]).toBe('First worksheet')
  click('Sheet 2')
  expect(currentGrid().props.data[0][0]).toBe('Second worksheet')
  click('Planning')
  expect(currentGrid().props.data[0][0]).toBe('First worksheet')
})

test.each([
  ['', 'blur'], ['  \t ', 'blur'], ['', 'Enter'], ['  \t ', 'Enter'],
])('empty inline rename %j restores the original name on %s', (name, finish) => {
  const root = open()
  click('Blank Grid')
  edit('Keep this cell')
  doubleClickTab('Sheet 1')
  typeTabName('Original name')
  pressTabKey('Enter')
  doubleClickTab('Original name')
  typeTabName(name)
  const input = root.findByType('input').props
  if (finish === 'Enter') pressTabKey('Enter')
  act(() => input.onBlur())
  expect(root.findAllByType('input')).toHaveLength(0)
  expect(root.findAllByProps({ role: 'alert' })).toHaveLength(0)
  expect(button('Original name').props['aria-current']).toBe('page')
  expect(button('Actions for Original name')).toBeDefined()
  expect(currentGrid().props.data[0][0]).toBe('Keep this cell')
})

test.each(['OK', 'Close rename conflict', 'Escape', 'Enter'])('duplicate rename dialog dismisses via %s and allows correction without losing data', dismissal => {
  const root = open()
  click('Blank Grid')
  edit('First data')
  addSheet()
  edit('Second data')
  doubleClickTab('Sheet 2')
  typeTabName('  sHeEt 1  ')
  pressTabKey('Enter')
  const dialog = root.findByProps({ 'data-testid': 'worksheet-rename-conflict' })
  expect(dialog.findByType('h1').children).toEqual(['There was a problem'])
  expect(dialog.findByType('p').children).toEqual(['A sheet with the name ‘sHeEt 1’ already exists. Please enter another name.'])
  expect(root.findByType('input').props['aria-label']).toBe('Rename Sheet 2')
  expect(currentGrid().props.data[0][0]).toBe('Second data')
  // Moving focus into the dialog blurs the input; this must not reopen or duplicate it.
  act(() => root.findByType('input').props.onBlur())
  expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(1)
  if (dismissal === 'Escape') {
    act(() => dialog.props.onKeyDown({ key: 'Escape' }))
  } else if (dismissal === 'Enter') {
    const preventDefault = vi.fn()
    act(() => dialog.findByType('p').props.onKeyDown({ key: 'Enter', preventDefault }))
    expect(preventDefault).toHaveBeenCalledOnce()
  } else click(dismissal)
  expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(0)
  expect(root.findByType('input').props.value).toBe('  sHeEt 1  ')
  typeTabName('Planning')
  pressTabKey('Enter')
  expect(button('Planning').props['aria-current']).toBe('page')
  expect(currentGrid().props.data[0][0]).toBe('Second data')
  click('Sheet 1')
  expect(currentGrid().props.data[0][0]).toBe('First data')
  // Keeping the original sheet's own name is valid.
  doubleClickTab('Sheet 1')
  typeTabName('  Sheet 1  ')
  pressTabKey('Enter')
  expect(root.findAll(node => node.type === 'section' && node.props['data-testid']?.startsWith('worksheet-'))).toHaveLength(0)
  expect(button('Sheet 1')).toBeDefined()
})

test('inline rename validates duplicates on blur and Enter, and does not submit during IME composition', () => {
  const root = open()
  click('Blank Grid')
  addSheet()
  doubleClickTab('Sheet 2')
  typeTabName('sheet 1')
  act(() => root.findByType('input').props.onBlur())
  expect(root.findByProps({ 'data-testid': 'worksheet-rename-conflict' }).findByType('p').children).toEqual([`A sheet with the name ‘${root.findByType('input').props.value.trim()}’ already exists. Please enter another name.`])
  expect(root.findByType('input').props.isInvalid).toBe(true)
  click('OK')
  typeTabName('sheet 1')
  pressTabKey('Enter')
  expect(root.findByProps({ 'data-testid': 'worksheet-rename-conflict' }).findByType('p').children).toEqual([`A sheet with the name ‘${root.findByType('input').props.value.trim()}’ already exists. Please enter another name.`])
  click('OK')
  typeTabName('Delivery')
  pressTabKey('Enter', true)
  expect(root.findAllByType('input')).toHaveLength(1)
  const committedInput = root.findByType('input').props
  pressTabKey('Enter')
  act(() => committedInput.onBlur())
  expect(root.findAllByType('input')).toHaveLength(0)
  expect(button('Delivery').props['aria-current']).toBe('page')
  expect(button('Sheet 1')).toBeDefined()
})

test('deletion preserves the inactive selection and uses right then left neighbours', () => {
  open()
  click('Blank Grid')
  addSheet()
  addSheet()
  actions('Sheet 1', 'Delete')
  click('Delete')
  expect(button('Sheet 3').props['aria-current']).toBe('page')
  addSheet()
  click('Sheet 3')
  actions('Sheet 3', 'Delete')
  click('Delete')
  expect(button('Sheet 4').props['aria-current']).toBe('page')
  actions('Sheet 4', 'Delete')
  click('Delete')
  expect(button('Sheet 2').props['aria-current']).toBe('page')
})

test('Basic and Raw JQL remain editable without Forge requests or fabricated results', async () => {
  const root = open()
  click('Blank Grid')
  edit('Keep this value')
  click('Filter')
  expect(button('Save').props.disabled).toBe(true)
  click('Status')
  const search = root.findByProps({ 'aria-label': 'Search status' })
  act(() => search.props.onChange({ target: { value: 'Done' } }))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) })
  click('Add field')
  click('Priority')
  click('JQL')
  act(() => root.findByType('textarea').props.onChange({ target: { value: 'status = Done' } }))
  expect(root.findByType('textarea').props.value).toBe('status = Done')
  expect(button('Run query').props.disabled).toBe(true)
  expect(button('Refresh').props.disabled).toBe(true)
  expect(currentGrid().props.data[0][0]).toBe('Keep this value')
})

test('remounting the preview resets worksheets and values', () => {
  open()
  click('Blank Grid')
  edit('Temporary')
  act(() => renderer!.unmount())
  const root = open()
  expect(root.findByProps({ id: 'worksheet-content' }).findByType('h2').children).toContain('Start your spreadsheet')
  click('Blank Grid')
  expect(currentGrid().props.data[0][0]).toBe('')
})

test('preview activation requires both development mode and the explicit flag', async () => {
  for (const [development, flag, expected] of [
    [true, 'true', true], [true, 'false', false], [true, undefined, false], [false, 'true', false],
  ] as const) {
    vi.resetModules()
    vi.stubEnv('DEV', development)
    vi.stubEnv('VITE_WORKSPACE_PREVIEW', flag)
    const { isWorkspacePreview } = await import('@/app/previewMode')
    expect(isWorkspacePreview).toBe(expected)
  }
})
