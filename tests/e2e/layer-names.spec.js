import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A layer's name is any text the user types: it must not be split, escaped or taken for another layer by the panel.
const DRAWING = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer"><title>A</title><rect id="r" x="20" y="20" width="60" height="40" fill="#ff0000" /></g>
  <g class="layer"><title>Sky, clouds :: far</title></g>
  <g class="layer"><title>B</title></g>
</svg>`

test('the move-to-layer list offers each layer once, under its whole name', async ({ page }) => {
  await visitAndApproveStorage(page)
  await setSvgSource(page, DRAWING)
  const options = await page.evaluate(() => {
    window.svgEditor.rightPanel.populateLayers()
    const select = document.querySelector('#selLayerNames').shadowRoot.querySelector('select')
    return [...select.options].map((o) => [o.textContent, o.value])
  })
  expect(options.slice(0, -1)).toEqual([['B', 'B'], ['Sky, clouds :: far', 'Sky, clouds :: far'], ['A', 'A']])
})
