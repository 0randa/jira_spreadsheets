import { test } from './fixtures'

// checks the shared page fixture itself, so React warnings can't hide in the server log again
test('a React warning in the browser console fails the test', async ({ page }) => {
  test.fail()
  await page.evaluate(() => console.error('Warning: Each child in a list should have a unique "key" prop.%s', ''))
})

test('the known react-scrolllock warning and failed requests do not fail the test', async ({ page }) => {
  await page.evaluate(() => {
    console.error('Warning: %s: Support for defaultProps will be removed from function components.%s', 'LockToggle', '')
    console.error('Failed to load resource: the server responded with a status of 503 (Service Unavailable)')
  })
})
