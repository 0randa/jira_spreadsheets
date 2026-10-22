import { expect, test as base } from '@playwright/test'
import type { Page, Route } from '@playwright/test'
import type { Cell, CellInput, SaveCellsRequest } from '../../shared/api'

export const test = base.extend({
  page: async ({ page }, runTest) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.text().includes('Maximum update depth exceeded')) errors.push(message.text())
    })
    await runTest(page)
    expect(errors, 'Unexpected browser errors').toEqual([])
  },
})

export const cell = (page: Page, row = 0, col = 0) =>
  page.locator('.ht_master tbody tr').nth(row).locator('td').nth(col)

export const savedCell = (input: CellInput): Cell => ({
  ...input, sheetId: 's1', isBold: false, isItalic: false, fontSize: null,
  fontColor: null, updatedBy: null, updatedAt: '',
})

export async function backend(page: Page, initial: CellInput[] = []) {
  const saved = new Map(initial.map(input => [`${input.rowIdx}:${input.colIdx}`, savedCell(input)]))
  const writes: CellInput[][] = []
  const queries: string[] = []
  const controls = {
    saved, writes, queries,
    query: async (route: Route) => route.fulfill({ json: { metric: 'count', value: 7, approximate: true } }),
    refresh: async (route: Route) => route.fulfill({ json: { results: [...saved.values()]
      .filter(item => item.kind === 'jql')
      .map(item => ({ cell: `${String.fromCharCode(65 + item.colIdx)}${item.rowIdx + 1}`, ok: true, count: 7 })) } }),
    save: async (route: Route) => {
      const { cells } = route.request().postDataJSON() as SaveCellsRequest
      for (const input of cells) saved.set(`${input.rowIdx}:${input.colIdx}`, savedCell(input))
      await route.fulfill({ json: { results: cells.map(({ rowIdx, colIdx }) => ({ rowIdx, colIdx, ok: true })) } })
    },
  }
  await page.route('**/__forge/*', async route => {
    const name = route.request().url().split('/').at(-1)
    if (name === 'getSheet') return route.fulfill({ json: { sheet: { id: 's1', name: 'Sheet 1' }, cells: [...saved.values()] } })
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

export async function rawQuery(page: Page, jql: string) {
  await page.getByRole('button', { name: 'Filter', exact: true }).click()
  await page.getByRole('tab', { name: 'JQL', exact: true }).click()
  await page.getByLabel('JQL query', { exact: true }).fill(jql)
  await page.getByRole('button', { name: 'Run query', exact: true }).click()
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
