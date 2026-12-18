import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A control handle stays drawn while it is dragged, whichever node owns it: pressing a node's outgoing handle (`c1`)
// selects the node after it, whose own handles are the other pair.
test.describe('Dragged control handle stays visible', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <path id="p1" d="M 100 200 C 150 100 250 100 300 200 C 350 300 450 300 500 200" fill="none" stroke="#000000" stroke-width="2"/>
      </g>
    </svg>`)
    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      const path = document.querySelector('#svgcontent #p1')
      canv.selectOnly([path], true)
      canv.pathActions.toEditMode(path)
    })
  })

  const shown = (page, id) => page.evaluate((i) => document.getElementById(i)?.getAttribute('display') === 'inline', id)

  for (const [name, node, grip] of [['outgoing (c1)', 1, 'ctrlpointgrip_2c1'], ['incoming (c2)', 1, 'ctrlpointgrip_1c2']]) {
    test(`the ${name} handle is visible during its drag`, async ({ page }) => {
      await page.evaluate((n) => window.svgEditor.svgCanvas.getPathObj().selectPt(n), node)
      expect(await shown(page, grip)).toBe(true)
      const box = await page.locator(`#${grip}`).boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + 30, box.y - 20, { steps: 5 })
      expect(await shown(page, grip)).toBe(true)
      expect(await shown(page, grip.replace('ctrlpointgrip', 'ctrlLine'))).toBe(true)
      await page.mouse.up()
    })
  }
})
