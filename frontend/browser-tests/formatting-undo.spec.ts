import { expect } from '@playwright/test'
import { test, backend, cell, edit, openSheet, redo, undo } from './fixtures'

test('toolbar bold is one undo step, in order with the edit before it, and each step saves', async ({ page }) => {
  const api = await backend(page)
  await openSheet(page)
  await edit(page, 'hello')
  await cell(page).click()
  await page.getByRole('button', { name: 'Bold', exact: true }).click()
  await expect(cell(page)).toHaveCSS('font-weight', '700')
  await expect.poll(() => api.writes.at(-1)?.[0]?.isBold).toBe(true)

  // the toolbar click took focus, so give it back to the grid; no editor is open
  await cell(page).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(cell(page)).toHaveCSS('font-weight', '400')
  await expect(cell(page)).toHaveText('hello')
  await expect.poll(() => api.writes.at(-1)?.[0]?.isBold).toBe(false)

  await redo(page)
  await expect(cell(page)).toHaveCSS('font-weight', '700')
  await expect.poll(() => api.writes.at(-1)?.[0]?.isBold).toBe(true)

  // two undos: the bold, then the typing before it
  await undo(page)
  await undo(page)
  await expect(cell(page)).toHaveText('')
  await expect.poll(() => api.saved.get('0:0')?.kind).toBe('empty')
})
