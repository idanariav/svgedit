import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openMainMenu, setSvgSource } from './helpers.js'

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

test.describe('Keys while the main menu is open', () => {
  test('Delete and the arrows leave the selected shape alone', async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title><rect id="kept" x="100" y="100" width="100" height="80" fill="#f00"/></g></svg>')
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('kept')], true))
    await page.locator('se-menu #popupToggle').focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Delete')
    const rect = page.locator('#svgcontent #kept')
    await expect(rect).toHaveAttribute('x', '100')
    await expect(rect).not.toHaveAttribute('transform', /./)
  })
})
