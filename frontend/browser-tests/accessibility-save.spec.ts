import { expect } from '@playwright/test'
import type { Page, Route } from '@playwright/test'
import { test, backend, cell, edit, openSheet } from './fixtures'

async function dismissReload(page: Page) {
  const dialog = page.waitForEvent('dialog')
  const reload = page.evaluate(() => window.location.reload())
  const warning = await dialog
  expect(warning.type()).toBe('beforeunload')
  await warning.dismiss()
  await reload
}

test('save feedback tracks newer edits, failures and retry; reload never flushes pending work', async ({ page }) => {
  const api = await backend(page)
  const completeSave = api.save
  const requests: Route[] = []
  api.save = async route => { requests.push(route) }
  await openSheet(page)
  await expect(page.getByRole('banner').getByText('All changes saved', { exact: true })).toBeVisible()
  await edit(page, 'first')
  await expect(page.getByRole('banner').getByText('Saving changes…', { exact: true })).toBeVisible()
  await edit(page, 'second')
  await expect.poll(() => requests.length).toBe(1)
  await completeSave(requests[0])
  await expect.poll(() => requests.length).toBe(2)
  await expect(page.getByRole('banner').getByText('All changes saved', { exact: true })).toHaveCount(0)
  await requests[1].fulfill({ status: 503, body: 'Offline' })
  await expect(page.getByRole('alert')).toContainText('Offline')
  await expect(page.getByRole('banner').getByText('Changes not saved', { exact: true })).toBeVisible()
  await dismissReload(page)
  expect(api.writes).toHaveLength(2)
  await expect(cell(page)).toHaveText('second')
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect.poll(() => requests.length).toBe(3)
  await completeSave(requests[2])
  await expect(page.getByRole('banner').getByText('All changes saved', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  let warned = false
  page.on('dialog', dialog => { warned = true; void dialog.dismiss() })
  await page.reload()
  await expect(cell(page)).toHaveText('second')
  expect(warned).toBe(false)
})

test('uncommitted editor drafts warn on reload and Escape removes the warning', async ({ page }) => {
  const api = await backend(page)
  await openSheet(page)
  await cell(page).dblclick()
  await page.locator('textarea.handsontableInput:visible').fill('draft')
  await expect(page.getByRole('banner').getByText('Unsaved changes', { exact: true })).toBeVisible()
  await dismissReload(page)
  expect(api.writes).toHaveLength(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('banner').getByText('All changes saved', { exact: true })).toBeVisible()
  let warned = false
  page.on('dialog', dialog => { warned = true; void dialog.dismiss() })
  await page.reload()
  await expect(cell(page)).toHaveText('')
  expect(warned).toBe(false)
})

test('a rejected cell stays unsaved and requires correction instead of a misleading retry', async ({ page }) => {
  const api = await backend(page)
  const completeSave = api.save
  api.save = route => route.fulfill({ json: { results: [{ rowIdx: 0, colIdx: 0, ok: false, error: 'Rejected value' }] } })
  await openSheet(page)
  await edit(page, 'rejected')
  await expect(page.getByRole('alert')).toContainText('Correct the rejected cell')
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0)
  await dismissReload(page)
  api.save = completeSave
  await edit(page, 'corrected')
  await expect(page.getByRole('banner').getByText('All changes saved', { exact: true })).toBeVisible()
})

test('query popup supports focus entry, tab keyboard navigation, ARIA relationships and return focus', async ({ page }) => {
  await backend(page)
  await openSheet(page)
  const trigger = page.getByRole('button', { name: 'Insert Metric', exact: true })
  await trigger.click()
  const basic = page.getByRole('tab', { name: 'Basic', exact: true })
  const raw = page.getByRole('tab', { name: 'JQL', exact: true })
  await expect(basic).toBeFocused()
  await expect(basic).toHaveAttribute('tabindex', '0')
  await expect(raw).toHaveAttribute('tabindex', '-1')
  await basic.press('ArrowRight')
  await expect(raw).toBeFocused()
  await expect(raw).toHaveAttribute('aria-selected', 'true')
  const panel = page.getByRole('tabpanel', { name: 'JQL', exact: true })
  await expect(panel).toHaveAttribute('id', (await raw.getAttribute('aria-controls'))!)
  await expect(panel).toHaveAttribute('aria-labelledby', (await raw.getAttribute('id'))!)
  await raw.press('ArrowRight')
  await expect(basic).toBeFocused()
  await basic.press('End')
  await expect(raw).toBeFocused()
  await raw.press('Home')
  await expect(basic).toBeFocused()
  await basic.press('ArrowLeft')
  await expect(raw).toBeFocused()
  await raw.press('Tab')
  await expect(page.getByLabel('JQL query', { exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(page.getByRole('dialog', { name: 'Insert Metric', exact: true })).toHaveCount(0)
  await trigger.press('Enter')
  await expect(basic).toBeFocused()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(trigger).toBeFocused()
  await trigger.click()
  // the formula bar is a plain field outside the popup; Refresh would disable itself and drop focus.
  // the popup hangs over the bar's right half, so click its left end
  const outside = page.getByRole('textbox', { name: 'Cell contents', exact: true })
  await outside.click({ position: { x: 20, y: 10 } })
  await expect(outside).toBeFocused()
  await expect(page.getByRole('dialog', { name: 'Insert Metric', exact: true })).toHaveCount(0)
})

test('rename restores the targeted worksheet focus on Enter/Escape but not blur', async ({ page }) => {
  await backend(page)
  await openSheet(page)
  await page.getByRole('button', { name: 'Add worksheet', exact: true }).click()
  await page.getByRole('button', { name: 'Blank Grid', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sheet 2', exact: true })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Actions for Sheet 1', exact: true }).click()
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Rename Sheet 1', exact: true })
  await expect(input).toBeFocused()
  await input.fill('Planning')
  await input.press('Enter')
  await expect(page.getByRole('group', { name: 'Planning worksheet', exact: true })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Planning', exact: true })).toHaveCSS('outline-style', 'none')
  await expect(page.getByRole('button', { name: 'Sheet 2', exact: true })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Actions for Planning', exact: true }).click()
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Rename Planning', exact: true }).press('Escape')
  await expect(page.getByRole('button', { name: 'Planning', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Actions for Planning', exact: true }).click()
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
  await page.getByRole('textbox', { name: 'Rename Planning', exact: true }).fill('Renamed')
  // Blurring to an outside control saves the rename but must not pull focus
  // back to the edited tab. The header is disabled while the rename saves,
  // so focus can't stay on the clicked button itself.
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  const renamed = page.getByRole('button', { name: 'Renamed', exact: true })
  await expect(renamed).toBeVisible()
  await expect(renamed).not.toBeFocused()
  await expect(page.getByRole('button', { name: 'Sheet 2', exact: true })).toHaveAttribute('aria-current', 'page')
})
