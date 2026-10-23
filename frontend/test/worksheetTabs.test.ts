import { createElement, forwardRef } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { WorksheetTabs } from '@/features/workbook/WorksheetTabs'
import styles from '@/features/workbook/WorksheetTabs.module.css'

vi.mock('@atlaskit/button/default/button', () => ({
  default: forwardRef<HTMLButtonElement, { children: ReactNode; onClick: () => void; onDoubleClick?: () => void }>(
    ({ children, onClick, onDoubleClick }, ref) => createElement('button', { ref, onClick, onDoubleClick }, children)),
}))
vi.mock('@atlaskit/textfield', () => ({
  default: forwardRef<HTMLInputElement, Record<string, unknown>>((props, ref) => createElement('input', { ...props, ref })),
}))
vi.mock('@atlaskit/button/icon/button', () => ({
  default: ({ label, onClick, isDisabled }: { label: string; onClick: () => void; isDisabled?: boolean }) =>
    createElement('button', { 'aria-label': label, onClick, disabled: isDisabled }, label),
}))
vi.mock('@atlaskit/popup/compositional/popup', () => ({ Popup: () => null }))
vi.mock('@atlaskit/popup/compositional/popup-trigger', () => ({ PopupTrigger: () => null }))
vi.mock('@atlaskit/popup/compositional/popup-content', () => ({ PopupContent: () => null }))
vi.mock('@atlaskit/modal-dialog', () => ({
  default: () => null, ModalHeader: () => null, ModalTitle: () => null, ModalBody: () => null, ModalFooter: () => null,
}))
vi.mock('@/features/workbook/icons', () => ({ AddIcon: () => null, ChevronLeftIcon: () => null, ChevronRightIcon: () => null, CrossIcon: () => null }))

let renderer: ReactTestRenderer
let resize: () => void
const disconnect = vi.fn()
const observe = vi.fn()
const sheets = Array.from({ length: 10 }, (_, i) => ({ id: String(i), name: `Sheet ${i + 1}` }))
let width: number
let contentWidth: number
let scrollLeft: number
const scrollBy = vi.fn(({ left }: { left: number }) => {
  scrollLeft = Math.max(0, Math.min(contentWidth - width, scrollLeft + left))
})
const strip = {
  get clientWidth() { return width },
  get scrollWidth() { return contentWidth },
  get scrollLeft() { return scrollLeft },
  scrollBy,
  getBoundingClientRect: () => ({ left: 50, right: 50 + width }),
}
const list = {}
const focusTab = vi.fn()
const focusGroup = vi.fn()
const focusInput = vi.fn()
const tabNode = (index: number) => ({
  focus: focusGroup,
  querySelector: () => ({ focus: focusTab }),
  getBoundingClientRect: () => ({ left: 50 + index * 100 - scrollLeft, right: 50 + (index + 1) * 100 - scrollLeft }),
})
let props: ComponentProps<typeof WorksheetTabs>

beforeEach(() => {
  vi.clearAllMocks()
  width = 300
  contentWidth = 1000
  scrollLeft = 0
  props = { sheet: sheets[0], worksheets: sheets, isChoosing: false, sheetButtonRef: null,
    onAdd: vi.fn(), onOpenSheet: vi.fn(), onSelectSheet: vi.fn() }
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe = observe
    disconnect = disconnect
  })
})
afterEach(() => {
  act(() => renderer?.unmount())
  vi.unstubAllGlobals()
})

function open() {
  act(() => {
    renderer = create(createElement(WorksheetTabs, props), {
      createNodeMock: element => {
        if (element.type === 'input') return { focus: focusInput, select: vi.fn() }
        if (element.props.className === styles.strip) return strip
        if (element.props.className === styles.tabs) return list
        if (element.type === 'div' && element.props.className?.split(' ').includes(styles.tab)) {
          const name = element.props.children[0].props.children
          return tabNode(sheets.findIndex(sheet => sheet.name === name))
        }
        return null
      },
    })
  })
}
function button(label: string) { return renderer.root.findByProps({ 'aria-label': label }) }
function click(label: string) { act(() => button(label).props.onClick()) }
function update(next: Partial<typeof props>) {
  props = { ...props, ...next }
  act(() => renderer.update(createElement(WorksheetTabs, props)))
}

test('Enter focuses the tab group without a button ring; Escape restores the name button', async () => {
  props.onCommitRename = vi.fn(async () => null)
  open()
  const startEditing = () => act(() => {
    renderer.root.findAllByType('button').find(node => node.children.includes('Sheet 1'))!.props.onDoubleClick()
  })
  startEditing()
  expect(focusInput).toHaveBeenCalledWith({ preventScroll: true })
  act(() => renderer.root.findByType('input').props.onChange({ currentTarget: { value: 'Planning' } }))
  const input = renderer.root.findByType('input').props
  await act(async () => {
    input.onKeyDown({ key: 'Enter', nativeEvent: {}, preventDefault: vi.fn(), stopPropagation: vi.fn() })
    input.onBlur()
  })
  expect(props.onCommitRename).toHaveBeenCalledExactlyOnceWith('0', 'Planning')
  expect(renderer.root.findAllByType('input')).toHaveLength(0)
  expect(focusGroup).toHaveBeenCalledWith({ preventScroll: true })
  expect(focusTab).not.toHaveBeenCalled()

  // Escape retains the existing keyboard focus restoration when cancelling.
  startEditing()
  act(() => renderer.root.findByType('input').props.onKeyDown({
    key: 'Escape', nativeEvent: {}, preventDefault: vi.fn(), stopPropagation: vi.fn(),
  }))
  expect(focusTab).toHaveBeenCalledWith({ preventScroll: true })
})

test('fixed controls surround tabs; arrows page only the strip and stop at either end', () => {
  open()
  const buttons = renderer.root.findAllByType('button')
  expect(buttons.map(button => button.children.join(''))).toEqual([
    'Scroll worksheets left', 'Add worksheet', ...sheets.map(sheet => sheet.name), 'Scroll worksheets right',
  ])
  expect(buttons.every(button => button.props.onDoubleClick === undefined)).toBe(true)
  expect(button('Scroll worksheets left').props.disabled).toBe(true)
  expect(button('Scroll worksheets right').props.disabled).toBe(false)
  click('Scroll worksheets right')
  expect(scrollBy).toHaveBeenLastCalledWith({ left: 300, behavior: 'auto' })
  expect(scrollLeft).toBe(300)
  expect(button('Scroll worksheets left').props.disabled).toBe(false)
  click('Scroll worksheets right')
  click('Scroll worksheets right')
  expect(scrollLeft).toBe(700)
  expect(button('Scroll worksheets right').props.disabled).toBe(true)
  click('Scroll worksheets left')
  expect(scrollLeft).toBe(400)
  expect(props.onSelectSheet).not.toHaveBeenCalled()
  expect(props.onOpenSheet).not.toHaveBeenCalled()
  expect(props.onAdd).not.toHaveBeenCalled()
  click('Add worksheet')
  expect(props.onAdd).toHaveBeenCalledOnce()
})

test('trackpad scroll and resizing refresh arrow availability; observers are cleaned up', () => {
  open()
  expect(observe).toHaveBeenCalledWith(strip)
  expect(observe).toHaveBeenCalledWith(list)
  scrollLeft = 700
  act(() => renderer.root.findByProps({ className: styles.strip }).props.onScroll())
  expect(button('Scroll worksheets right').props.disabled).toBe(true)
  width = 1200
  scrollLeft = 0
  act(() => resize())
  expect(button('Scroll worksheets left').props.disabled).toBe(true)
  expect(button('Scroll worksheets right').props.disabled).toBe(true)
  width = 200
  act(() => resize())
  expect(button('Scroll worksheets right').props.disabled).toBe(false)
  act(() => renderer.unmount())
  expect(disconnect).toHaveBeenCalledOnce()
})

test('selection, creation and keyboard focus reveal tabs without selecting on focus', () => {
  props = { ...props, worksheets: sheets.slice(0, 9) }
  open()
  update({ sheet: sheets[8] })
  expect(scrollLeft).toBe(600)
  update({ worksheets: sheets, sheet: sheets[9] })
  expect(scrollLeft).toBe(700)
  const firstTab = renderer.root.findAll(node => node.type === 'div' && Boolean(node.props.onFocus))[0]
  act(() => firstTab.props.onFocus({ currentTarget: tabNode(0) }))
  expect(scrollLeft).toBe(0)
  expect(props.onSelectSheet).not.toHaveBeenCalled()
  // Native focus on a visible tab does not move the strip again.
  scrollBy.mockClear()
  act(() => firstTab.props.onFocus({ currentTarget: tabNode(0) }))
  expect(scrollBy).not.toHaveBeenCalled()
})

test('deletion updates count and overflow, preserving singular and empty states', () => {
  open()
  const count = () => renderer.root.findByProps({ className: styles.count }).children.join('')
  expect(count()).toBe('10 sheets')
  contentWidth = 100
  update({ worksheets: [sheets[0]], sheet: sheets[0] })
  expect(count()).toBe('1 sheet')
  expect(button('Scroll worksheets right').props.disabled).toBe(true)
  update({ worksheets: [], sheet: null })
  expect(renderer.root.findAllByProps({ className: styles.count })).toHaveLength(0)
  expect(button('Scroll worksheets left').props.disabled).toBe(true)
  expect(button('Scroll worksheets right').props.disabled).toBe(true)
})
