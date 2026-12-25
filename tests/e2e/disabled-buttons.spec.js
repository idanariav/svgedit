import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A button that ignores clicks must look it: `disabled` is a presence attribute, `disabled=""` included.
const greyed = (locator) => locator.evaluate((el) => el.shadowRoot.querySelector('div').classList.contains('disabled'))

test.describe('Disabled buttons look disabled', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('Undo and Redo are greyed on a fresh drawing', async ({ page }) => {
    expect(await greyed(page.locator('#tool_undo'))).toBe(true)
    expect(await greyed(page.locator('#tool_redo'))).toBe(true)
  })

  test('the end layers of the appearance stack grey their move arrow', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'base', x: 100, y: 100, width: 200, height: 100, fill: '#ff0000', stroke: '#000000' } })
      c.selectOnly([el], true)
      window.svgEditor.commands.run('appearance_add_stroke')
    })
    const arrows = await page.locator('#appearance_rows se-button[disabled]').evaluateAll((els) =>
      els.map((el) => el.shadowRoot.querySelector('div').classList.contains('disabled')))
    expect(arrows.length).toBeGreaterThan(0)
    expect(arrows).not.toContain(false)
  })
})
