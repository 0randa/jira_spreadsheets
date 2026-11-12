import { expect, test } from 'vitest'
import { lastUpdatedLabel } from '@/features/workbook/updateNotice'

test('server times without a zone are read as utc', () => {
  const expected = new Date('2026-11-11T09:05:00.000Z').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  expect(lastUpdatedLabel('2026-11-11 09:05:00.000')).toBe(`Last updated ${expected}`)
  expect(lastUpdatedLabel(null)).toBe('')
})
