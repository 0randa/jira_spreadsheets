import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, expect, test, vi } from 'vitest'
import { WorksheetTabs } from '@/features/workbook/WorksheetTabs'
import { WorksheetChooser } from '@/features/workbook/WorksheetChooser'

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
