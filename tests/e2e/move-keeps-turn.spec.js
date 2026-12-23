import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument, rotationDriftOf } from './helpers.js'

// A turn written behind a translate() or scale() (imports do) shows in the angle panel. A move once folded the list into one
// matrix(), and the angle read 0 from then on: the selection box was no longer turned.

const SVG = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="cp"><rect x="-100" y="-100" width="300" height="300"/></clipPath></defs>
<g class="layer" id="layer1"><title>Layer 1</title>
  <g id="group" transform="translate(100 100) rotate(30)"><rect x="0" y="0" width="80" height="40" fill="red"/></g>
  <rect id="clipped" x="0" y="0" width="80" height="40" fill="blue" clip-path="url(#cp)" transform="translate(300 100) rotate(30)"/>
  <rect id="plain" x="0" y="0" width="80" height="40" fill="green" transform="translate(100 300) rotate(30)"/>
  <g id="scaled" transform="scale(1.5) rotate(30 220 210)"><rect x="180" y="190" width="80" height="40" fill="teal"/></g>
</g></svg>`

const read = (page, id) => page.evaluate((id) => {
  const c = window.svgEditor.svgCanvas
  const el = document.getElementById(id)
  const m = document.getElementById('svgcontent').getCTM().inverse().multiply(el.getCTM())
  const b = el.getBBox()
  const p = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(m)
  return { angle: c.getRotationAngle(el), centre: [p.x, p.y], axis: [m.a, m.b], html: el.outerHTML, undo: c.undoMgr.getUndoStackSize() }
}, id)

const MOVES = {
  drag: async (page, centre) => dragInDocument(page, { x: centre[0], y: centre[1] }, { x: centre[0] + 30, y: centre[1] + 20 }),
  nudge: async (page) => page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements(30, 20))
}

test.describe('a move keeps a turn written behind another term', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((svg) => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.svgCanvas.setSvgString(svg)
      window.svgEditor.svgCanvas.clearSelection()
    }, SVG)
  })

  for (const id of ['group', 'clipped', 'plain', 'scaled']) {
    for (const [name, move] of Object.entries(MOVES)) {
      test(`${id}, ${name}`, async ({ page }) => {
        await page.evaluate((id) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(id)], true), id)
        const before = await read(page, id)
        await move(page, before.centre)
        const after = await read(page, id)
        expect(after.angle).toBeCloseTo(30, 3)
        expect(after.centre[0] - before.centre[0]).toBeGreaterThan(20)
        expect(after.axis[0]).toBeCloseTo(before.axis[0], 4)
        expect(after.axis[1]).toBeCloseTo(before.axis[1], 4)
        expect(await rotationDriftOf(page, id)).toBeLessThan(0.01)
        expect(after.undo).toBe(before.undo + 1)
        await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
        expect((await read(page, id)).html).toBe(before.html)
      })
    }
  }
})
