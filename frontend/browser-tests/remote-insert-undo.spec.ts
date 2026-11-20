import { expect } from '@playwright/test'
import { test, backend, cell, edit, openSheet, savedCell, undo } from './fixtures'

test('undo after another viewer inserts a row does not write the old value into the moved cell', async ({ page }) => {
  const api = await backend(page, [{ rowIdx: 1, colIdx: 0, kind: 'manual', value: 'old' }])
  await openSheet(page)
  await expect(cell(page, 1)).toHaveText('old')
  await edit(page, 'new', 1)
  await expect.poll(() => api.saved.get('1:0')?.value).toBe('new')

  // another viewer inserts a row above A2, so A2 is blank and A2's text moves to A3
  api.saved.delete('1:0')
  api.saved.set('2:0', savedCell({ rowIdx: 2, colIdx: 0, kind: 'manual', value: 'new' }))
  await page.evaluate(() => (window as unknown as { fireRealtime: (payload: unknown) => void })
    .fireRealtime({ sheetId: 's1', type: 'cell_changed' }))
  await expect(cell(page, 2)).toHaveText('new')
  await expect(cell(page, 1)).toHaveText('')

  const writesBeforeUndo = api.writes.length
  await cell(page, 2).click()
  await undo(page)

  // the old step points at a cell that moved, so undo must not touch the grid or save
  await expect(cell(page, 1)).toHaveText('')
  await expect(cell(page, 2)).toHaveText('new')
  await page.waitForTimeout(500)
  expect(api.writes.slice(writesBeforeUndo)).toEqual([])
  expect(api.saved.has('1:0')).toBe(false)
})
