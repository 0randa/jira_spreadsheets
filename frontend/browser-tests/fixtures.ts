import { expect, test as base } from '@playwright/test'
import type { ConsoleMessage, Page, Route } from '@playwright/test'
import type { Cell, CellInput, SaveCellsRequest, SheetSummary } from '../../shared/api'

/**
 * Checks whether a browser console message is an app problem that should fail the test.
 * covers render loops, React's dev warnings and our ErrorBoundary catching a render error.
 * "Failed to load resource" lines don't count: some tests fail requests on purpose
 * @param message - the browser console message
 * @returns true when the test should fail
 */
function isAppConsoleError(message: ConsoleMessage) {
  const text = message.text()
  if (text.includes('Maximum update depth exceeded')) return true
  if (message.type() !== 'error') return false
  // react-scrolllock (used by @atlaskit/modal-dialog, even its latest version)
  // still sets defaultProps on LockToggle, so React 18.3 warns when a modal opens
  const isScrollLockWarning = text.includes('defaultProps') && text.includes('LockToggle')
  if (isScrollLockWarning) return false
  // React prints every dev warning (keys, act, unknown DOM props...) as "Warning: ..."
  if (text.startsWith('Warning:')) return true
  return text.startsWith('Unable to render the spreadsheet')
}

export const test = base.extend({
  page: async ({ page }, runTest) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (isAppConsoleError(message)) errors.push(message.text())
    })
    await runTest(page)
    expect(errors, 'Unexpected browser errors').toEqual([])
  },
})

export const cell = (page: Page, row = 0, col = 0) =>
  page.locator('.ht_master tbody tr').nth(row).locator('td').nth(col)

// a style-only input has no content, so it saves as an empty cell
// a jql cell saves with no result yet
export const savedCell = (input: CellInput): Cell => ({
  ...(input.kind === undefined ? { ...input, kind: 'empty' as const, value: null }
    : input.kind === 'jql' ? { ...input, result: null, syncedAt: null } : input),
  sheetId: 's1', isBold: false, isItalic: false, fontSize: null,
  fontColor: null, isStrikethrough: false, fillColor: null, hAlign: null,
  fontFamily: null, borders: null, updatedBy: null, updatedAt: '',
})

export async function backend(page: Page, initial: CellInput[] = []) {
  const saved = new Map(initial.map(input => [`${input.rowIdx}:${input.colIdx}`, savedCell(input)]))
  const sheets: SheetSummary[] = [{ id: 's1', name: 'Sheet 1', type: 'blank', order: 0 }]
  const sheetCells = new Map<string, Map<string, Cell>>([['s1', saved]])
  const writes: CellInput[][] = []
  const queries: string[] = []
  const controls = {
    saved, writes, queries, sheets, sheetCells,
    query: async (route: Route) => route.fulfill({ json: { metric: 'count', value: 7, approximate: true } }),
    refresh: async (route: Route) => {
      const { sheetId } = route.request().postDataJSON() as { sheetId: string }
      expect(sheetCells.has(sheetId)).toBe(true)
      return route.fulfill({ json: { results: [...sheetCells.get(sheetId)!.values()]
        .filter(item => item.kind === 'jql')
        .map(item => ({ cell: `${String.fromCharCode(65 + item.colIdx)}${item.rowIdx + 1}`, ok: true, count: 7 })) } })
    },
    save: async (route: Route) => {
      const { sheetId, cells } = route.request().postDataJSON() as SaveCellsRequest
      expect(sheetCells.has(sheetId)).toBe(true)
      for (const input of cells) sheetCells.get(sheetId)!.set(`${input.rowIdx}:${input.colIdx}`, { ...savedCell(input), sheetId })
      await route.fulfill({ json: { results: cells.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true })) } })
    },
  }
  await page.route('**/__forge/*', async route => {
    const name = route.request().url().split('/').at(-1)
    if (name === 'listSheets') return route.fulfill({ json: { sheets } })
    if (name === 'createSheet') {
      const sheet: SheetSummary = { id: `s${sheets.length + 1}`, name: `Sheet ${sheets.length + 1}`, type: 'blank', order: sheets.length }
      sheets.push(sheet)
      sheetCells.set(sheet.id, new Map())
      return route.fulfill({ json: { sheet } })
    }
    if (name === 'renameSheet') {
      const { sheetId, name: nextName } = route.request().postDataJSON() as { sheetId: string; name: string }
      const sheet = sheets.find(item => item.id === sheetId)!
      if (sheets.some(item => item.id !== sheetId && item.name.toLowerCase() === nextName.trim().toLowerCase())) {
        return route.fulfill({ json: { error: { code: 'NAME_CONFLICT', message: `A sheet with the name ‘${nextName.trim()}’ already exists. Please enter another name.` } } })
      }
      sheet.name = nextName.trim()
      return route.fulfill({ json: { sheet } })
    }
    if (name === 'deleteSheet') {
      const { sheetId } = route.request().postDataJSON() as { sheetId: string }
      const index = sheets.findIndex(item => item.id === sheetId)
      if (index !== -1) sheets.splice(index, 1)
      sheetCells.delete(sheetId)
      return route.fulfill({ json: { deletedSheetId: sheetId } })
    }
    if (name === 'getSheet') {
      const { sheetId } = route.request().postDataJSON() as { sheetId: string }
      const sheet = sheets.find(item => item.id === sheetId)
      expect(sheet).toBeDefined()
      return route.fulfill({ json: { sheet, cells: [...sheetCells.get(sheetId)!.values()] } })
    }
    if (name === 'runQuery') {
      queries.push((route.request().postDataJSON() as { jql: string }).jql)
      return controls.query(route)
    }
    if (name === 'refreshSheet') return controls.refresh(route)
    if (name === 'saveCells') {
      writes.push((route.request().postDataJSON() as SaveCellsRequest).cells)
      return controls.save(route)
    }
    if (name === 'getFilterOptions') return route.fulfill({ json: { options: [] } })
    // a token that never expires during a test, so the app doesn't ask again
    if (name === 'getRealtimeToken') return route.fulfill({ json: { channel: 'test', token: 'test', expiresAt: 4102444800 } })
    if (name === 'markSheetSeen') return route.fulfill({ json: { ok: true } })
    throw new Error(`Unexpected resolver: ${name}`)
  })
  return controls
}

export async function openSheet(page: Page) {
  await page.goto('/browser-tests/')
  await expect(cell(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled()
}

export async function edit(page: Page, value: string, row = 0, col = 0) {
  await cell(page, row, col).dblclick()
  await page.locator('textarea.handsontableInput:visible').fill(value)
  await page.keyboard.press('Enter')
  await expect(cell(page, row, col)).toHaveText(value)
}

// the Metric select's input is a 1px stand-in Playwright can't click,
// so open it from the keyboard the way a keyboard user would
export async function chooseMetric(page: Page, label: string) {
  await page.getByRole('combobox', { name: 'Metric' }).focus()
  await page.keyboard.press('ArrowDown')
  await page.getByRole('option', { name: label, exact: true }).click()
}

export async function rawQuery(page: Page, jql: string) {
  await page.getByRole('button', { name: 'Insert Metric', exact: true }).click()
  await page.getByRole('tab', { name: 'JQL', exact: true }).click()
  await page.getByLabel('JQL query', { exact: true }).fill(jql)
  await chooseMetric(page, 'Count of work items')
  await page.getByRole('button', { name: 'Insert', exact: true }).click()
}

export async function undo(page: Page) {
  // Finish the editor context: Ctrl/Cmd+Z inside it is native text undo.
  await page.keyboard.press('Escape')
  await expect(page.locator('.handsontableInputHolder')).toHaveClass(/ht_editor_hidden/)
  await page.keyboard.press('ControlOrMeta+z')
}
export async function redo(page: Page) {
  await page.keyboard.press('ControlOrMeta+Shift+z')
}
