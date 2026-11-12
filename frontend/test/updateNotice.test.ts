import { expect, test } from 'vitest'
import { hasChangedSinceVisit, lastRefreshedLabel } from '@/features/workbook/updateNotice'

const visit = (lastSeenAt: string | null, jiraChangedAt: string | null) => ({ lastSeenAt, jiraChangedAt, lastSyncedAt: null })

test('the notice shows only when Jira data changed after the last visit', () => {
  expect(hasChangedSinceVisit(visit('2026-11-10 09:00:00.000', '2026-11-11 09:00:00.000'))).toBe(true)
  expect(hasChangedSinceVisit(visit('2026-11-11 09:00:00.000', '2026-11-10 09:00:00.000'))).toBe(false)
  // first visit, or no Jira change ever
  expect(hasChangedSinceVisit(visit(null, '2026-11-11 09:00:00.000'))).toBe(false)
  expect(hasChangedSinceVisit(visit('2026-11-10 09:00:00.000', null))).toBe(false)
  expect(hasChangedSinceVisit(null)).toBe(false)
})

test('server times without a zone are read as utc', () => {
  const expected = new Date('2026-11-11T09:05:00.000Z').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  expect(lastRefreshedLabel('2026-11-11 09:05:00.000')).toBe(`Last refreshed ${expected}`)
  expect(lastRefreshedLabel(null)).toBe('')
})
