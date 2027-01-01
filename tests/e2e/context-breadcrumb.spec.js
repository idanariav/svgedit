import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The group breadcrumb (contextBreadcrumb.ts): which group is being edited, a click on a level goes there, Exit and Escape
// go up one level.

const SVG = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer" id="layer1"><title>Layer 1</title>
  <g id="avatar" data-name="Avatar"><rect id="body" x="60" y="60" width="40" height="100" fill="#0a0"/>
    <g id="arm" transform="rotate(20 120 130)"><rect id="hand" x="100" y="100" width="40" height="20" fill="#00f"/>
      <text id="note" x="100" y="150" font-size="16">Hi</text><path id="line" d="M100,170L160,170L160,200" fill="none" stroke="#000"/></g>
  </g>
</g></svg>`

const crumb = '.context_crumb'
const enter = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.setContext(document.getElementById(i)), id)
const context = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup()?.id ?? null)

test.describe('group breadcrumb', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((s) => window.svgEditor.svgCanvas.setSvgString(s), SVG)
  })

  test('is hidden at the top level and shows the trail inside a group', async ({ page }) => {
    await expect(page.locator(crumb)).toBeHidden()
    await enter(page, 'arm')
    await expect(page.locator(crumb)).toBeVisible()
    await expect(page.locator(crumb)).toHaveText(/Layer 1\s*›\s*Avatar\s*›\s*arm\s*Exit group/)
  })

  test('a click on a level goes there; the layer leaves the group', async ({ page }) => {
    await enter(page, 'arm')
    await page.locator(`${crumb} .context_crumb_step`, { hasText: 'Avatar' }).click()
    expect(await context(page)).toBe('avatar')
    await page.locator(`${crumb} .context_crumb_step`, { hasText: 'Layer 1' }).click()
    expect(await context(page)).toBeNull()
    await expect(page.locator(crumb)).toBeHidden()
  })

  test('Exit and Escape each go up one level', async ({ page }) => {
    await enter(page, 'arm')
    await page.locator(`${crumb} .context_crumb_exit`).click()
    expect(await context(page)).toBe('avatar')
    await page.evaluate(() => window.svgEditor.cancelTool())
    expect(await context(page)).toBeNull()
    await expect(page.locator(crumb)).toBeHidden()
  })

  // A node or text edit ends before the level changes: its own way out leaves every group, after the button had entered one
  for (const [what, id, begin] of [
    ['a text edit', 'note', () => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('note')], true)
      c.textActions.select(document.getElementById('note'), 105, 150)
    }],
    ['a node edit', 'line', () => window.svgEditor.svgCanvas.pathActions.toEditMode(document.getElementById('line'))]
  ]) {
    for (const [way, leave] of [
      ['Exit', (page) => page.locator(`${crumb} .context_crumb_exit`).click()],
      ['a level', (page) => page.locator(`${crumb} .context_crumb_step`, { hasText: 'Avatar' }).click()],
      ['the command', (page) => page.evaluate(() => window.svgEditor.commands.run('object_exit_isolation'))]
    ]) {
      test(`${way} during ${what} ends it and goes up one level`, async ({ page }) => {
        await enter(page, 'arm')
        await page.evaluate(begin)
        const before = await page.evaluate((i) => document.getElementById(i).outerHTML, id)
        await leave(page)
        await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select')
        expect(await context(page)).toBe('avatar')
        await expect(page.locator(crumb)).toHaveText(/Layer 1\s*›\s*Avatar\s*Exit group/)
        expect(await page.evaluate((i) => document.getElementById(i).outerHTML, id)).toBe(before)
      })
    }
  }

  test('a Layers row picked during a text edit is selected inside its own group', async ({ page }) => {
    await enter(page, 'arm')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('note')], true)
      c.textActions.select(document.getElementById('note'), 105, 150)
      window.svgEditor.rightPanel.layerTree.selectObjects([document.getElementById('body')])
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id))).toEqual(['body'])
    expect(await context(page)).toBe('avatar')
  })

  test('names the layer the group is on, which in All Layers mode need not be the current one', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.createLayer('Layer 2')
      c.setContext(document.getElementById('arm'))
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurrentDrawing().getCurrentLayerName())).toBe('Layer 2')
    await expect(page.locator(crumb)).toHaveText(/Layer 1\s*›\s*Avatar\s*›\s*arm/)
  })

  test('stays out of the way of Draw Inside, which has its own hint', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('body')], true)
      window.svgEditor.commands.run('draw_inside')
    })
    await expect(page.locator(crumb)).toBeHidden()
  })
})
