import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The defs keep one gradient per look: a paint may share a gradient only when that gradient would draw the same thing.

const setup = async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await visitAndApproveStorage(page)
  await page.evaluate(() => {
    window.svgEditor.configObj.pref('uiMode', 'desktop', true)
    document.querySelector('.svg_editor').classList.remove('ui-tablet')
    const c = window.svgEditor.svgCanvas
    for (const [id, x] of [['r1', 100], ['r2', 300]]) {
      c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { x, y: 100, width: 100, height: 80, fill: '#ff0000', id } })
    }
  })
  await page.waitForTimeout(300)
}
const select = async (page, id) => {
  await page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  await page.waitForTimeout(100)
}
/** Open the fill dialog on the selection, do `edit` in it and apply. */
const applyFill = async (page, edit) => {
  await page.locator('#fill_color').click()
  await page.waitForSelector('se-color-dialog', { state: 'attached' })
  await edit(page.locator('se-color-dialog'))
  await page.locator('se-color-dialog .cp-btn-primary').click()
  await expect(page.locator('se-color-dialog')).toHaveCount(0)
}
/** The spread of the gradient the shape's fill draws with. */
const spreadOf = (page, id) => page.evaluate((i) => {
  const ref = /url\(#(.+)\)/.exec(document.getElementById(i).getAttribute('fill'))?.[1]
  return ref ? document.getElementById(ref).getAttribute('spreadMethod') : null
}, id)
const fillOf = (page, id) => page.evaluate((i) => document.getElementById(i).getAttribute('fill'), id)

for (const tab of ['linear', 'radial']) {
  test(`changing only the spread of a ${tab} gradient takes effect, in one undo step`, async ({ page }) => {
    await setup(page)
    await select(page, 'r1')
    await applyFill(page, (d) => d.locator(`.cp-tab[data-tab="${tab}"]`).click())
    expect(await spreadOf(page, 'r1')).toBe('pad')
    const before = await fillOf(page, 'r1')

    await applyFill(page, (d) => d.locator('.cp-body-slot select').selectOption('repeat'))
    expect(await spreadOf(page, 'r1')).toBe('repeat')

    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await fillOf(page, 'r1')).toBe(before)
    expect(await spreadOf(page, 'r1')).toBe('pad')
    await page.evaluate(() => window.svgEditor.commands.run('tool_redo'))
    expect(await spreadOf(page, 'r1')).toBe('repeat')
  })
}

test("a plain gradient does not borrow another shape's repeating one", async ({ page }) => {
  await setup(page)
  await select(page, 'r1')
  await applyFill(page, async (d) => {
    await d.locator('.cp-tab[data-tab="linear"]').click()
    await d.locator('.cp-body-slot select').selectOption('repeat')
  })
  await select(page, 'r2')
  await applyFill(page, (d) => d.locator('.cp-tab[data-tab="linear"]').click())
  expect(await spreadOf(page, 'r2')).toBe('pad')
  expect(await spreadOf(page, 'r1')).toBe('repeat')
})

test('a saved and reloaded gradient is still shared, and keeps its spread', async ({ page }) => {
  await setup(page)
  const reflectRadial = async (d) => {
    await d.locator('.cp-tab[data-tab="radial"]').click()
    await d.locator('.cp-body-slot select').selectOption('reflect')
  }
  await select(page, 'r1')
  await applyFill(page, reflectRadial)
  await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.setSvgString(c.getSvgString())
  })
  const loaded = await fillOf(page, 'r1')
  await select(page, 'r2')
  await applyFill(page, reflectRadial)
  expect(await fillOf(page, 'r2')).toBe(loaded)
  expect(await spreadOf(page, 'r2')).toBe('reflect')
})

test('the same gradient applied to a second shape is still shared', async ({ page }) => {
  await setup(page)
  for (const id of ['r1', 'r2']) {
    await select(page, id)
    await applyFill(page, (d) => d.locator('.cp-tab[data-tab="linear"]').click())
  }
  expect(await fillOf(page, 'r2')).toBe(await fillOf(page, 'r1'))
})
