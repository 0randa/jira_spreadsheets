import { expect } from '@playwright/test'
import type { RowInput, SheetSummary, SprintCapacityRow } from '../../shared/api'
import { test, cell } from './fixtures'

const sheet: SheetSummary = { id: 's1', name: 'Sprint 1', type: 'sprint_capacity', order: 0 }
const person = (id: string, name: string, allocatedHours: number, inputs: SprintCapacityRow['inputs']): SprintCapacityRow => ({
  rowKey: `user:${id}`, jiraValues: { name, allocatedHours, hasMissingEstimates: false }, inputs,
})

test('a Sprint Capacity custom formula shows its result, saves refs by person and follows a reorder', async ({ page }) => {
  const saves: RowInput[][] = []
  let rows = [
    person('ana', 'Ana', 6, { available_hours: 8, 'custom:n': '={{available_hours@user:ana}}*2' }),
    person('ben', 'Ben', 3, { available_hours: 5 }),
  ]
  await page.route('**/__forge/*', async route => {
    const name = route.request().url().split('/').at(-1)
    if (name === 'listSheets') return route.fulfill({ json: { sheets: [sheet] } })
    if (name === 'getSheet') {
      return route.fulfill({ json: { sheet, cells: [], rows, config: { sprintId: 1, sprintName: 'Sprint 1', customColumns: [{ id: 'custom:n', name: 'Notes' }] } } })
    }
    if (name === 'saveRowInputs') {
      const { inputs } = route.request().postDataJSON() as { inputs: RowInput[] }
      saves.push(inputs)
      return route.fulfill({ json: { saved: inputs.length } })
    }
    if (name === 'getRealtimeToken') return route.fulfill({ json: { channel: 'test', token: 'test', expiresAt: 4102444800 } })
    if (name === 'refreshSheet') return route.fulfill({ json: { results: [] } })
    if (name === 'markSheetSeen') return route.fulfill({ json: { ok: true } })
    throw new Error(`Unexpected resolver: ${name}`)
  })

  await page.goto('/browser-tests/')
  // row 0 names the columns; Notes is column F, so Ana's =B2*2 is 8*2
  await expect(cell(page, 1, 0)).toHaveText('Ana')
  await expect(cell(page, 1, 5)).toHaveText('16')

  await cell(page, 2, 5).dblclick()
  await page.locator('textarea.handsontableInput:visible').fill('=SUM(F2,C3)')
  await page.keyboard.press('Enter')
  await expect.poll(() => saves.length).toBe(1)
  expect(saves[0]).toEqual([{ rowKey: 'user:ben', columnKey: 'custom:n', value: '=SUM({{custom:n@user:ana}},{{capacity:allocated@user:ben}})' }])
  await expect(cell(page, 2, 5)).toHaveText('19')
  // a refresh puts Ben first; the refs follow their people
  const bensFormula = saves[0][0].value ?? null
  rows = [{ ...rows[1], inputs: { ...rows[1].inputs, 'custom:n': bensFormula } }, rows[0]]
  await page.reload()
  await expect(cell(page, 1, 0)).toHaveText('Ben')
  await expect(cell(page, 1, 5)).toHaveText('19')
  await expect(cell(page, 2, 5)).toHaveText('16')
  await cell(page, 1, 5).click()
  await expect(page.getByRole('textbox', { name: 'Cell contents' })).toHaveValue('=SUM(F3,C2)')
})
