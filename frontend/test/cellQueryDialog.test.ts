import { createElement, forwardRef, useState } from 'react'
import type { ComponentProps } from 'react'
import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Frontend filter definitions: criteria supplied to the dialog under test
import { EMPTY_FILTER } from '@/features/jira-query/fields'
import { METRIC_REQUIRED } from '@/features/jira-query/types'
import type { FilterState, RunJqlProps } from '@/features/jira-query/types'

// Frontend UI: the dialog whose tab-specific actions are tested
import { CellQueryDialog } from '@/features/jira-query/CellQueryDialog'
import { filterPanelLeft } from '@/features/jira-query/filterPanelLeft'
import { BasicFilter } from '@/features/jira-query/BasicFilter'
import { MetricSelect } from '@/features/jira-query/MetricSelect'
import { JqlError } from '@/features/jira-query/JqlError'

// Exercise the actual dialog, tab switching, and JQL editor without Atlaskit's DOM dependencies.
vi.mock('@atlaskit/button/default/button', () => ({
  default: forwardRef<HTMLButtonElement, {
    children: ReactNode
    isDisabled?: boolean
    onClick?: () => void
    'aria-label'?: string
  }>(({ children, isDisabled, onClick, 'aria-label': ariaLabel }, ref) => createElement(
    'button', { ref, disabled: isDisabled, onClick, 'aria-label': ariaLabel }, children,
  )),
}))
vi.mock('@/features/jira-query/BasicFilter', () => ({ BasicFilter: () => null }))
vi.mock('@/features/jira-query/MetricSelect', () => ({ MetricSelect: () => null }))
vi.mock('@/features/workbook/icons', () => ({ AddIcon: () => null, FilterIconExp: () => null }))
vi.mock('@atlaskit/tooltip', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@atlaskit/button/filter-button', () => vi.importMock('@atlaskit/button/default/button'))

let renderer: ReactTestRenderer | undefined

type DialogProps = Omit<ComponentProps<typeof CellQueryDialog>, 'jql' | 'onJqlChange'> & { initialJql?: string }
function Dialog({ initialJql = '', ...props }: DialogProps) {
  const [jql, setJql] = useState(initialJql)
  return createElement(CellQueryDialog, { ...props, jql, onJqlChange: setJql })
}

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
  const onRunJql = vi.fn<RunJqlProps['onRunJql']>(async () => {})
  const props = { value, onChange: vi.fn(), onRunJql, onApply, isApplying }
  act(() => {
    renderer = create(createElement(Dialog, props))
  })
  const root = renderer!.root
  act(() => root.findAllByType('button')[0].props.onClick())
  const buttons = (label: string) => root.findAllByType('button').filter(
    (button) => button.children.includes(label),
  )
  return { root, buttons, onApply, onRunJql, props }
}

const countFilter: FilterState = { ...EMPTY_FILTER, metric: 'count' }
const doneFilter: FilterState = {
  ...countFilter, selected: { status: [{ label: 'Done', value: 'Done' }] },
}

test('the trigger button names its active criteria count in words', () => {
  const triggerName = (value: FilterState) => {
    const { root } = openDialog(value)
    return root.findAllByType('button')[0].props['aria-label']
  }
  expect(triggerName(EMPTY_FILTER)).toBe('Insert Metric')
  expect(triggerName(doneFilter)).toBe('Insert Metric, 1 filter active')
  const twoFilters: FilterState = {
    ...doneFilter,
    selected: { ...doneFilter.selected, assignee: [{ label: 'Sam', value: 'sam' }] },
  }
  expect(triggerName(twoFilters)).toBe('Insert Metric, 2 filters active')
})

test('Basic Insert submits with or without additional criteria', () => {
  const { buttons, onApply, onRunJql, props } = openDialog(countFilter)
  expect(buttons('Insert')[0].props.disabled).toBe(false)
  act(() => buttons('Insert')[0].props.onClick())
  expect(onApply).toHaveBeenCalledOnce()
  act(() => renderer!.update(createElement(Dialog, { ...props, value: doneFilter })))
  expect(buttons('Insert')[0].props.disabled).toBe(false)
  act(() => buttons('Insert')[0].props.onClick())
  expect(onApply).toHaveBeenCalledTimes(2)
  expect(onRunJql).not.toHaveBeenCalled()
})

test('Basic Insert without a metric shows an error instead of submitting', () => {
  const { root, buttons, onApply, props } = openDialog()
  const metricError = () => root.findByType(BasicFilter).props.metricError
  expect(metricError()).toBeUndefined()
  act(() => buttons('Insert')[0].props.onClick())
  expect(onApply).not.toHaveBeenCalled()
  expect(metricError()).toBe(METRIC_REQUIRED)
  act(() => renderer!.update(createElement(Dialog, { ...props, value: countFilter })))
  expect(metricError()).toBeUndefined()
  act(() => buttons('Insert')[0].props.onClick())
  expect(onApply).toHaveBeenCalledOnce()
})

test('a Basic filter that fails shows why under the filter', async () => {
  const { root, buttons, onApply } = openDialog(countFilter)
  onApply.mockRejectedValueOnce(new Error('You do not have permission to view this project.'))
  await act(async () => { await buttons('Insert')[0].props.onClick() })
  expect(root.findByType(JqlError).props.message).toBe('You do not have permission to view this project.')
})

test('Basic Insert remains disabled while applying', () => {
  const { buttons } = openDialog(doneFilter, true)
  expect(buttons('Inserting...')[0].props.disabled).toBe(true)
})

test('JQL tab Insert runs only its raw query with the selected metric', async () => {
  const { root, buttons, onApply, onRunJql } = openDialog(doneFilter)
  act(() => buttons('JQL')[0].props.onClick())
  expect(buttons('Cancel')).toHaveLength(1)
  expect(buttons('Insert')[0].props.disabled).toBe(true)
  act(() => root.findByType('textarea').props.onChange({ target: { value: 'status = Done' } }))
  await act(async () => { await buttons('Insert')[0].props.onClick() })
  expect(onRunJql).toHaveBeenCalledWith('status = Done', 'count')
  expect(onApply).not.toHaveBeenCalled()
})

test('JQL tab Insert without a metric shows an error instead of running', async () => {
  const { root, buttons, onRunJql } = openDialog()
  act(() => buttons('JQL')[0].props.onClick())
  act(() => root.findByType('textarea').props.onChange({ target: { value: 'status = Done' } }))
  await act(async () => { await buttons('Insert')[0].props.onClick() })
  expect(onRunJql).not.toHaveBeenCalled()
  expect(root.findByType(MetricSelect).props.error).toBe(METRIC_REQUIRED)
})

test('a dialog without Metric hides it and runs JQL with no metric', async () => {
  const onRunJql = vi.fn<RunJqlProps['onRunJql']>(async () => {})
  act(() => {
    renderer = create(createElement(Dialog, {
      value: EMPTY_FILTER, onChange: vi.fn(), onRunJql, onApply: vi.fn(),
      isApplying: false, showMetric: false, initialJql: 'status = Done',
    }))
  })
  const root = renderer!.root
  act(() => root.findAllByType('button')[0].props.onClick())
  expect(root.findAllByType(MetricSelect)).toHaveLength(0)
  const insert = () => root.findAllByType('button').filter((b) => b.children.includes('Insert'))[0]
  act(() => root.findAllByType('button').filter((b) => b.children.includes('JQL'))[0].props.onClick())
  expect(root.findAllByType(MetricSelect)).toHaveLength(0)
  await act(async () => { await insert().props.onClick() })
  expect(onRunJql).toHaveBeenCalledWith('status = Done', null)
})

test('JQL tab shows the error from a failed run', async () => {
  const { root, buttons, onRunJql } = openDialog(countFilter)
  onRunJql.mockRejectedValueOnce(new Error('Bad JQL'))
  act(() => buttons('JQL')[0].props.onClick())
  act(() => root.findByType('textarea').props.onChange({ target: { value: 'nope' } }))
  await act(async () => { await buttons('Insert')[0].props.onClick() })
  const alert = root.findByType(JqlError)
  expect(alert.props.message).toBe('Bad JQL')
  expect(alert.findByProps({ role: 'alert' }).findAllByType('span').map(span => span.children[0]))
    .toEqual(['JQL error:', 'Bad JQL'])
  expect(root.findByType('textarea').props['aria-invalid']).toBe(true)
})

test('Basic filter changes write their JQL into the JQL tab', () => {
  const { root, buttons, props } = openDialog(countFilter)
  act(() => root.findByType(BasicFilter).props.onChange(doneFilter))
  expect(props.onChange).toHaveBeenCalledWith(doneFilter)
  act(() => buttons('JQL')[0].props.onClick())
  expect(root.findByType('textarea').props.value).toBe('status IN ("Done")')
  act(() => root.findByType('textarea').props.onChange({ target: { value: 'status = Done' } }))
  act(() => root.findByType(MetricSelect).props.onChange('storyPoints'))
  expect(root.findByType('textarea').props.value).toBe('status = Done')
})

test('the JQL tab shows the JQL it is given', () => {
  act(() => {
    renderer = create(createElement(CellQueryDialog, {
      value: countFilter, onChange: vi.fn(), onRunJql: vi.fn(), onApply: vi.fn(), isApplying: false,
      jql: 'status = Done', onJqlChange: vi.fn(),
    }))
  })
  const root = renderer!.root
  act(() => root.findAllByType('button')[0].props.onClick())
  act(() => root.findAllByType('button').find(button => button.children.includes('JQL'))!.props.onClick())
  expect(root.findByType('textarea').props.value).toBe('status = Done')
})

test('the Filter panel opens under the button when it fits in the window', () => {
  expect(filterPanelLeft(100, 588, 1280)).toBe(0)
})

test('the Filter panel moves left so it stays inside the window\'s right edge', () => {
  // button at 397 in a 600px window: the panel ends 16px from the right edge
  expect(filterPanelLeft(397, 568, 600)).toBe(600 - 16 - 568 - 397)
})

test('a Filter panel wider than the room is pinned to the window\'s left edge', () => {
  expect(filterPanelLeft(397, 700, 600)).toBe(16 - 397)
})
