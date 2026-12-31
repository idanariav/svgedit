import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openMainMenu } from './helpers.js'

test.describe('Main menu rows', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  const popup = (page) => page.locator('#main_button #menuPopup')

  for (const key of ['Enter', 'Space']) {
    test(`${key} presses the focused row`, async ({ page }) => {
      await openMainMenu(page)
      await page.locator('#tool_editor_prefs').focus()
      await page.keyboard.press(key)
      await expect(popup(page)).toBeHidden()
      await expect(page.locator('#svg_prefs')).toBeVisible()
    })
  }

  test('a row shows the key its command is bound to now', async ({ page }) => {
    const hint = (id) => page.locator(`#${id} .item-shortcut`)
    await page.evaluate(() => {
      const { hotkeys } = window.svgEditor
      for (const key of hotkeys.effectiveKeys('tool_command_search')) hotkeys.removeKey('tool_command_search', key)
      hotkeys.addKey('tool_export', 'alt+shift+x')
    })
    await openMainMenu(page)
    await expect(hint('tool_command_search')).toHaveText('')
    await expect(hint('tool_export')).toHaveText(/X$/)
    await page.evaluate(() => window.svgEditor.hotkeys.resetAll())
    await expect(hint('tool_command_search')).toHaveText(/K$/)
    await expect(hint('tool_export')).toHaveText('')
  })
})
