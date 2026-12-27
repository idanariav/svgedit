import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

// Pressing a layer's name fades the other layers until the pointer leaves it. That is a view state: the drawing keeps
// every layer's own opacity, also while the fade is on (a save then holds what the user drew).
const DRAWING = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer"><title>Faint</title><rect id="a" x="10" y="10" width="40" height="40" fill="#f00" opacity="1"/></g>
  <g class="layer" opacity="0.3"><title>Sketch</title><rect id="b" x="80" y="10" width="40" height="40" fill="#00f"/></g>
  <g class="layer"><title>Ink</title><rect id="c" x="150" y="10" width="40" height="40" fill="#0f0"/></g>
</svg>`

const written = (page) => page.evaluate(() =>
  [...document.querySelectorAll('#svgcontent > g.layer')].map((g) => g.getAttribute('opacity')))
const shown = (page) => page.evaluate(() =>
  [...document.querySelectorAll('#svgcontent > g.layer')].map((g) => getComputedStyle(g).opacity))

test.describe('layer name highlight', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, DRAWING)
    await page.evaluate(() => window.svgEditor.rightPanel.showPanel('layers'))
  })

  test('fades the other layers on screen and writes nothing on the drawing', async ({ page }) => {
    const before = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    await page.locator('#layerlist td.layername', { hasText: 'Ink' }).click()
    expect(await shown(page)).toEqual(['0.5', '0.5', '1'])
    expect(await written(page)).toEqual([null, '0.3', null])
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())).toBe(before)

    await page.mouse.move(2, 2)
    expect(await shown(page)).toEqual(['1', '0.3', '1'])
    expect(await written(page)).toEqual([null, '0.3', null])
  })

  test('the fade ends when the rows are rebuilt under the pointer', async ({ page }) => {
    await page.locator('#layerlist td.layername', { hasText: 'Ink' }).click()
    await page.evaluate(() => window.svgEditor.rightPanel.populateLayers())
    expect(await shown(page)).toEqual(['1', '0.3', '1'])
  })
})
