import { expect } from '@playwright/test'
import type { FromJiraRow, RowInput, SheetSummary } from '../../shared/api'
import { test, cell, edit } from './fixtures'

const sheet: SheetSummary = { id: 's1', name: 'Epics', type: 'from_jira', order: 0 }
const issue = (id: string): FromJiraRow => ({
  rowKey: `issue:${id}`,
  jiraValues: { issueId: id, key: `MSD-${id}`, summary: `Epic ${id}`, status: 'To Do', assignee: null, issueType: 'Epic', priority: 'High' },
  inputs: {},
})

test('a From Jira custom column saves each edit, and Jira columns stay read-only', async ({ page }) => {
  const saves: RowInput[][] = []
  await page.route('**/__forge/*', async route => {
    const name = route.request().url().split('/').at(-1)
    if (name === 'listSheets') return route.fulfill({ json: { sheets: [sheet] } })
    if (name === 'getSheet') {
      return route.fulfill({ json: {
        sheet, cells: [], columnWidths: {}, rows: [issue('1'), issue('2')],
        config: { jql: 'type = Epic', editorMode: 'raw', customColumns: [{ id: 'custom:score', name: 'Score' }] },
      } })
    }
    if (name === 'saveRowInputs') {
      const { inputs } = route.request().postDataJSON() as { inputs: RowInput[] }
      saves.push(inputs)
      return route.fulfill({ json: { saved: inputs.length } })
    }
    if (name === 'getRealtimeToken') return route.fulfill({ json: { channel: 'test', token: 'test', expiresAt: 4102444800 } })
    if (name === 'markSheetSeen') return route.fulfill({ json: { ok: true } })
    throw new Error(`Unexpected resolver: ${name}`)
  })

  await page.goto('/browser-tests/')
  // row 0 names the columns, issues start on row 1; Score is column G
  await expect(cell(page, 1, 0)).toHaveText('MSD-1')

  await edit(page, '7', 1, 6)
  await expect.poll(() => saves.length).toBe(1)
  // a second edit after the save status changed still reaches the right issue
  await edit(page, '3', 2, 6)
  await expect.poll(() => saves.length).toBe(2)
  expect(saves).toEqual([
    [{ rowKey: 'issue:1', columnKey: 'custom:score', value: '7' }],
    [{ rowKey: 'issue:2', columnKey: 'custom:score', value: '3' }],
  ])

  // typing on a Jira cell changes nothing and saves nothing
  await cell(page, 1, 1).click()
  await page.keyboard.type('x')
  await page.keyboard.press('Enter')
  await expect(cell(page, 1, 1)).toHaveText('Epic 1')
  expect(saves).toHaveLength(2)
})
