import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument } from './helpers.js'

// The entered group can leave the drawing under the user (undo, redo, a delete). Kept current, the detached <g> took every
// shape drawn afterwards out of the drawing, and the work was lost.

const SVG = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer" id="layer1"><title>Layer 1</title>
  <rect id="a" x="60" y="60" width="40" height="40" fill="#0a0"/><rect id="b" x="120" y="60" width="40" height="40" fill="#00f"/>
</g></svg>`

const run = (page, id) => page.evaluate((i) => window.svgEditor.commands.run(i), id)
const context = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getCurrentGroup()?.id ?? null)
const select = (page, ...ids) => page.evaluate((list) => window.svgEditor.svgCanvas.selectOnly(list.map((i) => document.getElementById(i)), true), ids)

const group = async (page) => {
  await select(page, 'a', 'b')
  await run(page, 'tool_group_elements')
  return page.evaluate(() => document.getElementById('a').parentElement.id)
}

const expectADrawnRectToLand = async (page) => {
  expect(await context(page)).toBeNull()
  await expect(page.locator('.context_crumb')).toBeHidden()
  const rects = page.locator('#svgcontent rect')
  const before = await rects.count()
  await run(page, 'tool_rect')
  await dragInDocument(page, { x: 200, y: 200 }, { x: 260, y: 260 })
  await expect(rects).toHaveCount(before + 1)
}

test.describe('the entered group leaving the drawing', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((s) => window.svgEditor.svgCanvas.setSvgString(s), SVG)
  })

  test('undoing the grouping leaves it, and the next shape is drawn', async ({ page }) => {
    await group(page)
    await run(page, 'object_isolate')
    await run(page, 'tool_undo')
    await expectADrawnRectToLand(page)
  })

  test('a redo that ungroups it leaves it', async ({ page }) => {
    const id = await group(page)
    await select(page, id)
    await run(page, 'tool_ungroup')
    await run(page, 'tool_undo')
    await select(page, id)
    await run(page, 'object_isolate')
    await run(page, 'tool_redo')
    await expectADrawnRectToLand(page)
  })

  test('deleting it (an undo selects the group from inside it) leaves it', async ({ page }) => {
    const id = await group(page)
    await select(page, id)
    await page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements([10], [0]))
    await run(page, 'object_isolate')
    await run(page, 'tool_undo')
    await run(page, 'tool_delete')
    await expect(page.locator(`#${id}`)).toHaveCount(0)
    await expectADrawnRectToLand(page)
  })

  test('an undo that keeps the group stays inside it', async ({ page }) => {
    const id = await group(page)
    await run(page, 'object_isolate')
    await select(page, 'a')
    await page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements([10], [0]))
    await run(page, 'tool_undo')
    expect(await context(page)).toBe(id)
    await run(page, 'tool_redo')
    expect(await context(page)).toBe(id)
  })
})
