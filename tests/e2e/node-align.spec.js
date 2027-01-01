import { test, expect } from './fixtures.js'
import { openPanel, visitAndApproveStorage } from './helpers.js'

// Edit Nodes: Align and Distribute work on the selected nodes, from the Align panel and the `align_*` commands.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><g class="layer"><title>Layer 1</title>
  <path id="p" d="M100 100 L200 130 L300 90 L380 200" fill="none" stroke="#000" stroke-width="2"/>
</g></svg>`

const press = (page, x, y, mods) => page.evaluate((a) => window.svgEditor.automation.pointer([a]), { kind: 'click', x, y, mods })
// the nodes' coordinates, whatever way the path data is written
const nodesOf = (page) => page.evaluate(() => document.getElementById('p').getAttribute('d').match(/[\d.]+/g).map((n) => Math.round(Number(n))))
const enabled = (page, id) => page.evaluate((id) => window.svgEditor.commands.isEnabled(id), id)

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await visitAndApproveStorage(page)
  await page.evaluate(async (svg) => { await window.svgEditor.loadFromString(svg) }, SVG)
  await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'dblclick', x: 150, y: 115 }]))
  await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('pathedit')
  await press(page, 100, 100)
})

test('the Align panel aligns two Shift-selected nodes, in one undo step', async ({ page }) => {
  await press(page, 200, 130, { shift: true })
  const before = await nodesOf(page)

  await openPanel(page, 'align')
  await page.locator('#align_top_btn').click()

  expect(await nodesOf(page)).toEqual([100, 100, 200, 100, 300, 90, 380, 200])
  await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
  expect(await nodesOf(page)).toEqual(before)
})

test('marquee-selected nodes enable the Align and Distribute buttons', async ({ page }) => {
  await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 60, y: 60, to: { x: 420, y: 250 } }]))

  await openPanel(page, 'align')
  await expect(page.locator('#align_left_btn')).not.toHaveAttribute('disabled', /.*/)
  await page.locator('#distribute_h_btn').click()

  // equal gaps between the four nodes, ends where they were
  const xs = (await nodesOf(page)).filter((_, i) => i % 2 === 0)
  expect(xs).toEqual([100, 193, 287, 380])
})

test('Shift-clicking a node out of the selection takes Distribute away again', async ({ page }) => {
  await press(page, 200, 130, { shift: true })
  await press(page, 300, 90, { shift: true })
  await openPanel(page, 'align')
  await expect(page.locator('#distribute_h_btn')).not.toHaveAttribute('disabled', /.*/)

  await press(page, 300, 90, { shift: true })

  await expect(page.locator('#distribute_h_btn')).toHaveAttribute('disabled', /.*/)
  await expect(page.locator('#align_left_btn')).not.toHaveAttribute('disabled', /.*/)
})

test('one node has nothing to align, and object commands are off while editing nodes', async ({ page }) => {
  expect(await enabled(page, 'align_left')).toBe('Select two or more nodes')
  await expect(page.locator('#sidepanel_align')).toBeHidden()
  for (const id of ['tool_delete', 'tool_clone', 'tool_group_elements']) expect(await enabled(page, id)).toBe('No selection')
  await expect(page.locator('#props_kind')).toHaveText('Path')
})
