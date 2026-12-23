import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument } from './helpers.js'

// The two freehand shape modes have no button: a host arms them. A trail is drawn, and the release keeps the shape of its box.
for (const [mode, tag] of [['fhrect', 'rect'], ['fhellipse', 'ellipse']]) {
  test(`${mode} draws a trail and keeps a ${tag} of its bounding box, in one undo step`, async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((mode) => window.svgEditor.svgCanvas.setMode(mode), mode)
    const steps = () => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    const before = await steps()
    await dragInDocument(page, { x: 100, y: 100 }, { x: 260, y: 180 })
    const shape = page.locator(`#svgcontent g.layer > ${tag}`)
    await expect(shape).toHaveCount(1)
    await expect(shape).not.toHaveAttribute('data-se-ephemeral', /.*/)
    await expect(page.locator('#svgcontent polyline')).toHaveCount(0)
    expect(await steps()).toBe(before + 1)
  })
}
