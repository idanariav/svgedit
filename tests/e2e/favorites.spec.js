import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The Favorites dialog and the lists it shares with Command Search and the Hotkey Manager: a dialog closed with Escape
// opens again, a pick list offers only commands a pick can run, and starring by keyboard keeps your place.

const open = (page, tag) => page.locator(`${tag} dialog[open]`)
const run = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)

test.beforeEach(async ({ page }) => {
  await visitAndApproveStorage(page)
})

for (const [command, tag] of [['tool_favorites', 'se-favorites-dialog'], ['tool_hotkeys', 'se-hotkey-dialog']]) {
  test(`${tag} closed with Escape opens again`, async ({ page }) => {
    await run(page, command)
    await expect(open(page, tag)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(open(page, tag)).toHaveCount(0)
    await run(page, command)
    await expect(open(page, tag)).toBeVisible()
  })
}

test('the lists offer no command that needs a value a pick cannot give', async ({ page }) => {
  const offered = await page.evaluate(() => {
    const { hotkeys, commands } = window.svgEditor
    return hotkeys.listForUi().flatMap((g) => g.actions).map((a) => a.id)
      .filter((id) => Object.values(commands.get(id)?.params ?? {}).some((p) => p.required))
  })
  expect(offered).toEqual([])
})

test('a favorite stored from before that needs a value is no dead row in the right-click menu', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('svg-edit-favorites', JSON.stringify(['canvas_set_size', 'select_all'])))
  const box = await page.locator('#workarea').boundingBox()
  await page.mouse.click(box.x + 40, box.y + 40, { button: 'right' })
  await expect(page.locator('#cmenu_canvas a[href="#select_all"]')).toBeVisible()
  await expect(page.locator('#cmenu_canvas a[href="#canvas_set_size"]')).toHaveCount(0)
})

test('starring from the keyboard keeps the focus on that star', async ({ page }) => {
  await run(page, 'tool_favorites')
  const star = page.locator('se-favorites-dialog .fav-star[data-id="tool_undo"]')
  await star.focus()
  await page.keyboard.press('Space')
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(star).toBeFocused()
})

test('unstarring in the favorited-only view moves the focus to the star in its place', async ({ page }) => {
  await run(page, 'tool_favorites')
  await page.locator('se-favorites-dialog #fav_filter_fav').check()
  const stars = page.locator('se-favorites-dialog .fav-star')
  const second = await stars.nth(1).getAttribute('data-id')
  await stars.nth(0).focus()
  await page.keyboard.press('Space')
  await expect(stars.nth(0)).toHaveAttribute('data-id', second)
  await expect(stars.nth(0)).toBeFocused()
})
