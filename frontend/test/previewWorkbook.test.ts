import { createElement, forwardRef, useEffect, useImperativeHandle } from 'react'
import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import PreviewWorkbook from '@/features/workbook/PreviewWorkbook'
import type { SpreadsheetGridHandle } from '@/features/grid/types'
import { loadInvoke } from '@/api/bridge'

vi.mock('@/api/bridge', () => ({ loadInvoke: vi.fn(() => { throw new Error('Unexpected Forge data request') }) }))
vi.mock('@atlaskit/button/default/button', () => ({
  default: forwardRef<HTMLButtonElement, {
    children?: ReactNode; onClick?: () => void; isDisabled?: boolean; 'aria-label'?: string
    'aria-current'?: string; form?: string; type?: string
  }>((props, ref) => createElement('button', {
    ref, onClick: props.onClick, disabled: props.isDisabled, form: props.form, type: props.type,
    'aria-label': props['aria-label'], 'aria-current': props['aria-current'],
  }, props.children)),
}))
vi.mock('@atlaskit/button/icon/button', () => ({
  default: ({ label, onClick }: { label: string; onClick: () => void }) =>
    createElement('button', { onClick, 'aria-label': label }, label),
}))
vi.mock('@atlaskit/popup/popup', () => ({
  Popup: ({ isOpen, content, trigger }: {
    isOpen: boolean; content: () => ReactNode; trigger: (props: object) => ReactNode
  }) => createElement('div', null, trigger({}), isOpen ? content() : null),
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
vi.mock('@atlaskit/modal-dialog', () => {
  const Part = ({ children }: { children: ReactNode }) => createElement('div', null, children)
  return { default: Part, ModalBody: Part, ModalFooter: Part, ModalHeader: Part, ModalTitle: Part }
})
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

test('rename validation and deletion affect only the intended worksheet', () => {
  const root = open()
  click('Blank Grid')
  edit('Keep first')
  addSheet()
  edit('Keep second')
  actions('Sheet 1', 'Rename')
  const rename = (name: string) => {
    act(() => root.findByType('input').props.onChange({ currentTarget: { value: name } }))
    act(() => root.findByType('form').props.onSubmit({ preventDefault: () => {} }))
  }
  rename('  ')
  expect(root.findByProps({ role: 'alert' }).children).toContain('Enter a worksheet name.')
  rename('sheet 2')
  expect(root.findByProps({ role: 'alert' }).children).toContain('A worksheet with this name already exists.')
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
