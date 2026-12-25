import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage, openPanel } from './helpers.js'

// The Dash list writes the pattern it names: a list of lengths reaches the drawing whole.
test.describe('Dash style', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <rect id="box" x="50" y="100" width="100" height="80" fill="none" stroke="#000" stroke-width="3"/>
      </g>
    </svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('box')], true))
    await openPanel(page, 'appearance')
  })

  for (const [name, value] of [['dotted', '2,2'], ['dash-dot', '5,2,2,2'], ['dash-dot-dot', '5,2,2,2,2,2']]) {
    test(`choosing ${name} writes the whole pattern, in one undo step`, async ({ page }) => {
      const box = page.locator('#box')
      await page.locator('#stroke_style select').selectOption(value)
      await expect(box).toHaveAttribute('stroke-dasharray', value)
      await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
      expect(await box.getAttribute('stroke-dasharray')).toBeNull()
      await page.evaluate(() => window.svgEditor.commands.run('tool_redo'))
      await expect(box).toHaveAttribute('stroke-dasharray', value)
    })
  }

  test('a group and a second shape take the whole pattern, and the list shows it on reselect', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const add = (id, x) => canvas.addSVGElementsFromJson({ element: 'rect', attr: { id, x, y: 250, width: 40, height: 40, fill: 'none', stroke: '#000' } })
      canvas.selectOnly([add('a', 50), add('b', 120)], true)
      canvas.groupSelectedElements()
      canvas.selectOnly([canvas.getSelectedElements()[0], document.getElementById('box')], true)
    })
    await page.locator('#stroke_style select').selectOption('5,2,2,2')
    for (const id of ['a', 'b', 'box']) await expect(page.locator(`#${id}`)).toHaveAttribute('stroke-dasharray', '5,2,2,2')
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.clearSelection()
      canvas.selectOnly([document.getElementById('box')], true)
    })
    await expect(page.locator('#stroke_style select')).toHaveValue('5,2,2,2')
  })
})
