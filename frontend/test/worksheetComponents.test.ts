import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, expect, test, vi } from 'vitest'
import { WorksheetTabs } from '@/features/workbook/WorksheetTabs'
import { WorksheetChooser } from '@/features/workbook/WorksheetChooser'
import { defaultSprintChoice, sprintGroups } from '@/features/workbook/sprintChoices'
import { WorkbookHeader } from '@/features/workbook/WorkbookHeader'
import type { SprintOption } from '../../shared/api'

const restoreCssLoader = await vi.hoisted(async () => {
  const { createRequire } = await import('node:module')
  const require = createRequire(import.meta.url)
  const original = require.extensions['.css']
  // Node cannot parse Atlaskit's packaged CSS. Only skip styles for this SSR check.
  require.extensions['.css'] = () => {}
  return () => {
    if (original) require.extensions['.css'] = original
    else delete require.extensions['.css']
  }
})
afterAll(restoreCssLoader)

// Exercise the installed Atlaskit components, which the hook-level tests mock.
test('worksheet tabs render with real Atlaskit buttons and icons', () => {
  const html = renderToStaticMarkup(createElement(WorksheetTabs, {
    sheet: { id: 'saved-sheet', name: 'Delivery summary' },
    isChoosing: false,
    onOpenSheet: () => {},
    onAdd: () => {},
    sheetButtonRef: null,
  }))
  expect(html).toContain('Delivery summary')
  expect(html).toContain('Add worksheet')
})

test('worksheet chooser renders with real Atlaskit cards and icons', () => {
  const html = renderToStaticMarkup(createElement(WorksheetChooser, { onBack: () => {} }))
  for (const name of ['Blank Grid', 'From Jira', 'Sprint Capacity Planning', 'Import CSV']) {
    expect(html).toContain(name)
  }
})

const sprints: SprintOption[] = [
  { id: 1, name: 'Sprint 1', state: 'closed' },
  { id: 2, name: 'Sprint 2', state: 'active' },
  { id: 3, name: 'Sprint 3', state: 'future' },
]

test('sprints that already have a sheet are greyed out but keep their real name', () => {
  const groups = sprintGroups(sprints, [2])
  expect(groups.map(group => group.label)).toEqual(['Active', 'Future', 'Closed'])
  expect(groups[0].options).toEqual([{ label: 'Sprint 2 (already has a sheet)', value: 2, name: 'Sprint 2', isDisabled: true }])
  expect(groups[1].options).toEqual([{ label: 'Sprint 3', value: 3, name: 'Sprint 3', isDisabled: false }])
})

test('the picker starts on the active sprint only if it has no sheet yet', () => {
  expect(defaultSprintChoice(sprints, [])).toMatchObject({ value: 2, name: 'Sprint 2' })
  expect(defaultSprintChoice(sprints, [2])).toBeNull()
})

test('the header shows a label between the title and the status', () => {
  const html = renderToStaticMarkup(createElement(WorkbookHeader, {
    label: createElement('span', null, 'Sprint 2'),
    status: 'All changes saved',
    hasWorksheet: true,
    isRefreshing: false,
    onRefresh: () => {},
    onExport: () => {},
  }))
  const title = html.indexOf('Spreadsheets')
  const label = html.indexOf('Sprint 2')
  expect(title).toBeLessThan(label)
  expect(label).toBeLessThan(html.indexOf('All changes saved'))
})
