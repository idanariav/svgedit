import { test, expect } from './fixtures.js'

test.describe('Dialog helpers', () => {
  test('seAlert creates alert dialog', async ({ page }) => {
    await page.goto('/index.html')
    await page.waitForFunction(() => typeof window.seAlert === 'function')

    const created = await page.evaluate(() => {
      const before = document.querySelectorAll('se-plain-alert-dialog').length
      window.seAlert('Cover alert dialog')
      const after = document.querySelectorAll('se-plain-alert-dialog').length
      return after > before
    })

    expect(created).toBe(true)
  })
})
