// Vitest: assertions for Basic-filter query generation
import { test, expect } from 'vitest'

// Frontend filter logic and types: build JQL from selected criteria
import {
  EMPTY_FILTER,
  countActiveFields,
} from '@/features/jira-query/fields'
import { buildFilterJql } from '@/features/jira-query/jql'
import type { FilterState } from '@/features/jira-query/types'

test('nothing ticked gives an empty filter', () => {
  expect(buildFilterJql(EMPTY_FILTER)).toBe('')
  expect(countActiveFields(EMPTY_FILTER)).toBe(0)
})

test('choices in a field are grouped and fields are joined with AND', () => {
  const filter: FilterState = {
    ...EMPTY_FILTER,
    selected: {
      type: [{ value: 'Bug', label: 'Bug' }],
      status: [
        { value: 'To Do', label: 'To Do' },
        { value: 'In Progress', label: 'In Progress' },
      ],
    },
  }

  // follows the order of the fields on the left, not the order they were ticked
  expect(buildFilterJql(filter)).toBe(
    'status IN ("To Do", "In Progress") AND type IN ("Bug")',
  )
  expect(countActiveFields(filter)).toBe(2)
})

test('Unassigned and Current user are not quoted, people are', () => {
  const filter: FilterState = {
    ...EMPTY_FILTER,
    selected: {
      assignee: [
        { value: 'currentUser()', label: 'Current user' },
        { value: 'EMPTY', label: 'Unassigned' },
        { value: '712020:ab-12', label: 'Sam Lee' },
      ],
    },
  }

  expect(buildFilterJql(filter)).toBe(
    'assignee IN (currentUser(), EMPTY, "712020:ab-12")',
  )
})

test('a label called EMPTY is still just a label', () => {
  const filter: FilterState = {
    ...EMPTY_FILTER,
    selected: { labels: [{ value: 'EMPTY', label: 'EMPTY' }] },
  }

  expect(buildFilterJql(filter)).toBe('labels IN ("EMPTY")')
})

test('quotes and backslashes in a value are escaped', () => {
  const filter: FilterState = {
    ...EMPTY_FILTER,
    selected: { labels: [{ value: 'a"b\\c', label: 'a"b\\c' }] },
  }

  expect(buildFilterJql(filter)).toBe('labels IN ("a\\"b\\\\c")')
})

test('a field that was removed no longer filters', () => {
  const filter: FilterState = {
    fields: ['status'],
    selected: { priority: [{ value: 'High', label: 'High' }] },
    metric: 'count',
  }

  expect(buildFilterJql(filter)).toBe('')
})
