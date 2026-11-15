import { createElement } from 'react'
import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance } from 'react-test-renderer'
import { expect, test, vi } from 'vitest'
import { AUTO_SUM_FUNCTIONS } from '@/features/toolbar/autoSum'
import { SpreadsheetToolbar } from '@/features/toolbar/SpreadsheetToolbar'

// popups use portals, so render their content inline instead
vi.mock('@atlaskit/popup/compositional/popup', () => ({
  Popup: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
vi.mock('@atlaskit/popup/compositional/popup-trigger', () => ({
  PopupTrigger: ({ children }: { children: (props: object) => ReactNode }) => children({}),
}))
vi.mock('@atlaskit/popup/compositional/popup-content', () => ({
  PopupContent: ({ children }: { children: () => ReactNode }) => children(),
}))
vi.mock('@atlaskit/button/icon/button', () => ({
  default: ({ label, onClick, isDisabled }: { label: string; onClick?: () => void; isDisabled?: boolean }) =>
    createElement('button', { onClick, 'aria-label': label, disabled: isDisabled }, label),
}))
vi.mock('@atlaskit/button/default/button', () => ({
  default: ({ children, isDisabled }: { children: ReactNode; isDisabled?: boolean }) =>
    createElement('button', { disabled: isDisabled }, children),
}))
vi.mock('@atlaskit/tooltip', () => ({
  default: ({ children }: { children: ReactNode | ((props: object) => ReactNode) }) =>
    createElement('div', null, typeof children === 'function' ? children({}) : children),
}))
vi.mock('@atlaskit/select/default', () => ({ default: () => null }))
vi.mock('@atlaskit/dropdown-menu/dropdown-menu', () => ({
  default: ({ children, trigger }: { children: ReactNode; trigger: unknown }) => createElement(
    'div',
    null,
    typeof trigger === 'function' ? trigger({ triggerRef: () => {} }) : trigger,
    children,
  ),
}))
vi.mock('@atlaskit/dropdown-menu/dropdown-menu-item-group', () => ({
  default: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
vi.mock('@atlaskit/dropdown-menu/dropdown-menu-item', () => ({
  default: ({ children, onClick }: { children: ReactNode; onClick: () => void }) =>
    createElement('button', { onClick }, children),
}))
vi.mock('@/features/workbook/icons', () => Object.fromEntries(
  ['AlignCenterIcon', 'AlignLeftIcon', 'AlignRightIcon', 'BoldIcon', 'BorderIcon', 'CopyIconExp',
    'FillColourIcon', 'ItalicsIcon', 'MoreIcon', 'PasteIcon', 'RedoIconExp', 'StrikethroughIcon',
    'UndoIconExp'].map(name => [name, () => null]),
))
vi.mock('@/features/toolbar/ToolbarIcons', () => ({ SumIcon: () => null, TextColourIcon: () => null }))
vi.mock('@/features/toolbar/BorderMenuIcon', () => ({ BorderMenuIcon: () => null }))

// jsdom-free: the toolbar measures itself, so give it a ResizeObserver that never fires
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
vi.stubGlobal('document', { body: {} })

const position = { rowIdx: 1, colIdx: 2 }

/** Renders the toolbar with spy callbacks. */
function renderToolbar(overrides: { canFormat?: boolean } = {}) {
  const onSetFillColor = vi.fn()
  const onAutoSum = vi.fn()
  let renderer!: ReturnType<typeof create>
  act(() => {
    renderer = create(createElement(SpreadsheetToolbar, {
      selectedCell: { current: position },
      onToggleFormatting: vi.fn(),
      onSetFillColor,
      onSetAlign: vi.fn(),
      onSetBorder: vi.fn(),
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      selectedFont: () => null,
      selectedSize: () => null,
      selectedAlign: () => null,
      queryControl: null,
      onCopy: vi.fn(),
      onPaste: vi.fn(),
      onAutoSum,
      ...overrides,
    }))
  })
  return { root: renderer.root, onSetFillColor, onAutoSum }
}

/** Finds the button with this aria-label. */
function buttonLabelled(root: ReactTestInstance, label: string) {
  return root.findAll(node => node.type === 'button' && node.props['aria-label'] === label)[0]
}

test('the fill popup lists No fill first, then ten swatches, and No fill clears the fill', () => {
  const { root, onSetFillColor } = renderToolbar()
  act(() => buttonLabelled(root, 'Fill colour').props.onClick())
  const group = root.findByProps({ role: 'group', 'aria-label': 'Fill colour' })
  expect(group.findAllByType('button')).toHaveLength(10)

  // No fill comes before the swatch group
  const popupButtons = root.findAll(node => node.type === 'button' && node.props.className !== undefined)
  const noFill = popupButtons[0]
  expect(noFill.findAll(node => node.children.includes('No fill'))).toHaveLength(1)
  act(() => noFill.props.onClick())
  expect(onSetFillColor).toHaveBeenCalledWith(position, null)
})

test('the format controls are disabled when canFormat is false', () => {
  const { root } = renderToolbar({ canFormat: false })
  for (const label of ['Bold', 'Italics', 'Strikethrough', 'Text Colour', 'Fill colour', 'Borders', 'Sum']) {
    expect(buttonLabelled(root, label).props.disabled).toBe(true)
  }
  expect(buttonLabelled(root, 'Undo action').props.disabled).toBeFalsy()
})

test('the Sum menu items call onAutoSum with their function', () => {
  const { root, onAutoSum } = renderToolbar()
  for (const item of AUTO_SUM_FUNCTIONS) {
    const menuItem = root.findAll(node => node.type === 'button' && node.props.children === item.label && !node.props['aria-label'])[0]
    act(() => menuItem.props.onClick())
    expect(onAutoSum).toHaveBeenLastCalledWith(item.fn)
  }
  expect(onAutoSum).toHaveBeenCalledTimes(AUTO_SUM_FUNCTIONS.length)
})
