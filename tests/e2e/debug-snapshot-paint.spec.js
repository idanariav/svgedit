import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

test.describe('debug snapshot paint', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('says how a selected shape is painted, its ancestors included', async ({ page }) => {
    const paint = await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.setSvgString('<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>' +
        '<g id="faded" opacity="0.5"><path id="p1" d="M10,10 L50,10 L50,50z" fill="#ffffff" stroke="#000000" stroke-width="3" opacity="0.5"/></g></g></svg>')
      canvas.selectOnly([canvas.getSvgContent().querySelector('#p1')])
      return canvas.getDebugSnapshot().selection.paint
    })
    expect(paint).toEqual([expect.objectContaining({
      id: 'p1', visibility: 'visible', opacity: 0.25, stroke: 'rgb(0, 0, 0)', strokeWidth: '3px', fill: 'rgb(255, 255, 255)'
    })])
    expect(paint[0].hidden).toBeUndefined()
    expect(paint[0].size[0]).toBeGreaterThan(0)
  })
})
