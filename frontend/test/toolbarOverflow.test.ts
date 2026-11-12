import { expect, test } from 'vitest'
import { visibleGroupCount } from '@/features/toolbar/toolbarOverflow'

const widths = [100, 150, 200, 80]

test('every group shows when they all fit, with no room kept for ⋮', () => {
  expect(visibleGroupCount(widths, 530, 50)).toBe(4)
})

test('groups that do not fit fold from the right, keeping room for ⋮', () => {
  // 530 needed, 520 available: ⋮ takes 50, leaving 470 for 100 + 150 + 200
  expect(visibleGroupCount(widths, 520, 50)).toBe(3)
  expect(visibleGroupCount(widths, 400, 50)).toBe(2)
})

test('only the first group shows when there is room for just it and ⋮', () => {
  expect(visibleGroupCount(widths, 150, 50)).toBe(1)
})

test('no groups show when there is no room beside ⋮', () => {
  expect(visibleGroupCount(widths, 60, 50)).toBe(0)
})
