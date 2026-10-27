// React test renderer and Vitest: render controls and assert their interactions
import { createElement, forwardRef } from 'react'
import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Frontend filter definitions: criteria supplied to the dialog under test
import { EMPTY_FILTER } from '@/features/jira-query/fields'
import type { FilterState } from '@/features/jira-query/types'

// Frontend UI: the dialog whose tab-specific actions are tested
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'

// Exercise the actual dialog, tab switching, and JQL editor without Atlaskit's DOM dependencies.
vi.mock('@atlaskit/button/default/button', () => ({
  default: forwardRef<HTMLButtonElement, {
    children: ReactNode
    isDisabled?: boolean
    onClick?: () => void
  }>(({ children, isDisabled, onClick }, ref) => createElement('button', { ref, disabled: isDisabled, onClick }, children)),
}))
vi.mock('@/features/jira-query/BasicFilter', () => ({ BasicFilter: () => null }))
vi.mock('@/features/workbook/icons', () => ({ FilterIconExp: () => null }))
vi.mock('@atlaskit/button/filter-button', () => vi.importMock('@atlaskit/button/default/button'))

let renderer: ReactTestRenderer | undefined

beforeEach(() => {
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
})
afterEach(() => {
  if (renderer) act(() => renderer?.unmount())
  renderer = undefined
  vi.unstubAllGlobals()
})

function openDialog(value: FilterState = EMPTY_FILTER, isApplying = false) {
  const onApply = vi.fn()
  const onRunJql = vi.fn(async () => {})
  const props = { value, onChange: vi.fn(), onRunJql, onApply, isApplying }
  act(() => {
    renderer = create(createElement(CellQueryDialog, props))
  })
  const root = renderer!.root
  act(() => root.findAllByType('button')[0].props.onClick())
  const buttons = (label: string) => root.findAllByType('button').filter(
    (button) => button.children.includes(label),
  )
  return { root, buttons, onApply, onRunJql, props }
}

const doneFilter = {
  ...EMPTY_FILTER, selected: { status: [{ label: 'Done', value: 'Done' }] },
}

test('Basic Save submits with or without additional criteria', () => {
  const { buttons, onApply, onRunJql, props } = openDialog()
  expect(buttons('Save')[0].props.disabled).toBe(false)
  act(() => buttons('Save')[0].props.onClick())
  expect(onApply).toHaveBeenCalledOnce()
  act(() => renderer!.update(createElement(CellQueryDialog, { ...props, value: doneFilter })))
  expect(buttons('Save')[0].props.disabled).toBe(false)
  act(() => buttons('Save')[0].props.onClick())
  expect(onApply).toHaveBeenCalledTimes(2)
  expect(onRunJql).not.toHaveBeenCalled()
})

test('Basic Save remains disabled while applying', () => {
  const { buttons } = openDialog(doneFilter, true)
  expect(buttons('Saving...')[0].props.disabled).toBe(true)
})

test('JQL tab has no Basic Save and runs only its raw query', async () => {
  const { root, buttons, onApply, onRunJql } = openDialog(doneFilter)
  act(() => buttons('JQL')[0].props.onClick())
  expect(buttons('Save')).toHaveLength(0)
  expect(buttons('Run query')[0].props.disabled).toBe(true)
  act(() => root.findByType('textarea').props.onChange({ target: { value: 'status = Done' } }))
  await act(async () => { await buttons('Run query')[0].props.onClick() })
  expect(onRunJql).toHaveBeenCalledWith('status = Done')
  expect(onApply).not.toHaveBeenCalled()
  act(() => buttons('Basic')[0].props.onClick())
  expect(buttons('Save')).toHaveLength(1)
})
