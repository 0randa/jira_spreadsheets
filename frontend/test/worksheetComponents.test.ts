import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, create } from 'react-test-renderer'
import { afterAll, expect, test, vi } from 'vitest'
import { WorksheetTabs } from '@/features/workbook/WorksheetTabs'
import { WorksheetChooser } from '@/features/workbook/WorksheetChooser'
import { defaultSprintChoice, sprintGroups } from '@/features/workbook/sprintChoices'
import { WorkbookHeader } from '@/features/workbook/WorkbookHeader'
import { listSprints } from '@/api/capacity'
import type { SprintOption } from '../../shared/api'

vi.mock('@/api/capacity', () => ({ listSprints: vi.fn() }))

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

// The chooser's cards, each clicked through the real Atlaskit Pressable.
function clickCard(renderer: ReturnType<typeof create>, name: string) {
  const card = renderer.root.findByProps({ 'aria-label': name })
  act(() => card.props.onClick())
}

test('blank, Jira and sprint cards run their handlers; sprint opens the picker', () => {
  const onCreateBlank = vi.fn()
  const onCreateFromJira = vi.fn()
  const onCreateSprint = vi.fn()
  let renderer!: ReturnType<typeof create>
  act(() => {
    renderer = create(createElement(WorksheetChooser, { onCreateBlank, onCreateFromJira, onCreateSprint }))
  })
  clickCard(renderer, 'Blank Grid')
  expect(onCreateBlank).toHaveBeenCalledOnce()
  clickCard(renderer, 'From Jira')
  expect(onCreateFromJira).toHaveBeenCalledOnce()
  expect(onCreateSprint).not.toHaveBeenCalled()
  vi.mocked(listSprints).mockReturnValue(new Promise(() => {}))
  clickCard(renderer, 'Sprint Capacity Planning')
  expect(renderer.root.findByType('h2').children.join('')).toBe('Choose a sprint')
  act(() => renderer.unmount())
})

test('the CSV card opens the file picker when importing is available', () => {
  const click = vi.fn()
  let renderer!: ReturnType<typeof create>
  act(() => {
    renderer = create(createElement(WorksheetChooser, { onImportCsv: () => {} }), {
      createNodeMock: element => (element.type === 'input' ? { click } : null),
    })
  })
  clickCard(renderer, 'Import CSV')
  expect(click).toHaveBeenCalledOnce()
  act(() => renderer.unmount())
})

test('a card with no handler shows the not-yet-available screen', () => {
  let renderer!: ReturnType<typeof create>
  act(() => { renderer = create(createElement(WorksheetChooser, { onBack: () => {} })) })
  clickCard(renderer, 'Import CSV')
  expect(renderer.root.findByType('h2').children.join('')).toBe('Not yet available')
  act(() => renderer.unmount())
})
