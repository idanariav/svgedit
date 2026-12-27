import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The top bar's View menu (panels/viewMenu.ts): its rows, the settings popovers they open, and Escape.

const mode = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getMode())
const menuOpen = (page) => page.evaluate(() => document.querySelector('#view_menu').classList.contains('open'))
const popoverOpen = (page, id) => page.evaluate((id) => document.querySelector(`#${id}`).isOpen, id)
const rowLabel = (page, id) => page.locator(`.vm-row:has(> #${id}) .vm-label`)

test.describe('View menu', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.locator('#view_menu_button').click()
  })

  for (const id of ['tool_canvas_settings', 'grid_settings']) {
    test(`the ${id} row opens its popover after the icon closed it`, async ({ page }) => {
      await page.locator(`#${id} .trigger`).click()
      await page.locator(`#${id} .trigger`).click()
      expect(await popoverOpen(page, id)).toBe(false)
      await rowLabel(page, id).click()
      expect(await popoverOpen(page, id)).toBe(true)
    })

    test(`the ${id} button answers the keyboard after the pointer closed its popover`, async ({ page }) => {
      await page.locator(`#${id} .trigger`).click()
      await page.locator(`#${id} .trigger`).click()
      await page.locator(`#${id} .trigger`).press('Enter')
      expect(await popoverOpen(page, id)).toBe(true)
    })
  }

  test('Escape after a press on a row closes the menu and keeps the tool', async ({ page }) => {
    await rowLabel(page, 'tool_frame').click()
    expect(await mode(page)).toBe('frame')
    await page.keyboard.press('Escape')
    expect(await menuOpen(page)).toBe(false)
    expect(await mode(page)).toBe('frame')
    await page.keyboard.press('Escape')
    expect(await mode(page)).toBe('select')
  })

  test('Escape closes one layer at a time: the popover, the menu, then the tool', async ({ page }) => {
    await rowLabel(page, 'tool_frame').click()
    await rowLabel(page, 'grid_settings').click()
    await page.keyboard.press('Escape')
    expect(await popoverOpen(page, 'grid_settings')).toBe(false)
    expect(await menuOpen(page)).toBe(true)
    expect(await mode(page)).toBe('frame')
    await page.keyboard.press('Escape')
    expect(await menuOpen(page)).toBe(false)
    expect(await mode(page)).toBe('frame')
  })

  test('Escape in a field of a popover closes the popover and leaves the menu', async ({ page }) => {
    await page.locator('#grid_settings .trigger').click()
    await page.locator('#grid_settings #grid_step').focus()
    await page.keyboard.press('Escape')
    expect(await popoverOpen(page, 'grid_settings')).toBe(false)
    expect(await menuOpen(page)).toBe(true)
  })

  test('a rebound shortcut shows in the menu', async ({ page }) => {
    const keys = page.locator('.vm-row:has(> #tool_wireframe) .vm-keys')
    await expect(keys).toHaveText('F')
    await page.locator('#view_menu_button').click()
    await page.evaluate(() => {
      window.svgEditor.hotkeys.removeKey('tool_wireframe', 'f')
      window.svgEditor.hotkeys.addKey('tool_wireframe', 'f8')
    })
    await page.locator('#view_menu_button').click()
    await expect(keys).toHaveText('F8')
    await page.evaluate(() => window.svgEditor.hotkeys.resetAll())
  })
})
