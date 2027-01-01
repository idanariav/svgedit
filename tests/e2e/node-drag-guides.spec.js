import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Edit Nodes: dragging a node, with Shift snapping it into line with the path's other nodes.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><g class="layer"><title>Layer 1</title>
  <path id="p" d="M100 100 L200 130 L300 90 L380 200" fill="none" stroke="#000" stroke-width="2"/>
  <path id="c" d="M100 250 L200 250 L200 350 Z" fill="none" stroke="#000" stroke-width="2"/>
  <path id="h" d="M400 250 C430 210 470 210 500 250" fill="none" stroke="#000" stroke-width="2"/>
</g></svg>`

const pointer = (page, ...actions) => page.evaluate((a) => window.svgEditor.automation.pointer(a), actions)
const nodesOf = (page, id = 'p') => page.evaluate((id) => document.getElementById(id).getAttribute('d').match(/[\d.]+/g).map((n) => Math.round(Number(n))), id)
const edit = async (page, x, y) => {
  await pointer(page, { kind: 'dblclick', x, y })
  await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('pathedit')
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await visitAndApproveStorage(page)
  await page.evaluate(async (svg) => { await window.svgEditor.loadFromString(svg) }, SVG)
})

test('Shift-dragging the selected node moves it, snapped into line', async ({ page }) => {
  await edit(page, 150, 115)
  await pointer(page, { kind: 'click', x: 200, y: 130 })
  await pointer(page, { kind: 'drag', x: 200, y: 130, to: { x: 240, y: 103 }, mods: { shift: true } })
  expect(await nodesOf(page)).toEqual([100, 100, 240, 100, 300, 90, 380, 200])
})

test('Shift-dragging one of several selected nodes moves all of them', async ({ page }) => {
  await edit(page, 150, 115)
  await pointer(page, { kind: 'click', x: 200, y: 130 })
  await pointer(page, { kind: 'click', x: 300, y: 90, mods: { shift: true } })
  await pointer(page, { kind: 'drag', x: 200, y: 130, to: { x: 200, y: 170 }, mods: { shift: true } })
  expect(await nodesOf(page)).toEqual([100, 100, 200, 170, 300, 130, 380, 200])
})

test('the start node of a closed path does not snap to itself', async ({ page }) => {
  await edit(page, 150, 250)
  // in steps under the snap reach, as a hand moves
  await pointer(page, { kind: 'drag', x: 100, y: 250, to: { x: 60, y: 210 }, steps: 20, mods: { shift: true } })
  expect(await nodesOf(page, 'c')).toEqual([60, 210, 200, 250, 200, 350, 60, 210])
})

test('a Shift-click still takes a selected node out, on release', async ({ page }) => {
  await edit(page, 150, 115)
  await pointer(page, { kind: 'click', x: 200, y: 130 })
  await pointer(page, { kind: 'click', x: 300, y: 90, mods: { shift: true } })
  await pointer(page, { kind: 'click', x: 300, y: 90, mods: { shift: true } })
  await pointer(page, { kind: 'drag', x: 200, y: 130, to: { x: 200, y: 170 } })
  expect(await nodesOf(page)).toEqual([100, 100, 200, 170, 300, 90, 380, 200])
})

test('a Shift-drag of a node is one undo step, and Escape puts it back', async ({ page }) => {
  await edit(page, 150, 115)
  await pointer(page, { kind: 'click', x: 200, y: 130 })
  const before = await nodesOf(page)
  await pointer(page, { kind: 'down', x: 200, y: 130, mods: { shift: true } }, { kind: 'move', x: 240, y: 170, mods: { shift: true } })
  await page.keyboard.press('Escape')
  await pointer(page, { kind: 'up', x: 240, y: 170 })
  expect(await nodesOf(page)).toEqual(before)
  await pointer(page, { kind: 'drag', x: 200, y: 130, to: { x: 240, y: 170 }, mods: { shift: true } })
  expect(await nodesOf(page)).not.toEqual(before)
  await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
  expect(await nodesOf(page)).toEqual(before)
})

test('Shift holds a dragged handle to 15° steps round its node, however far the pointer travels', async ({ page }) => {
  await edit(page, 450, 220)
  await pointer(page, { kind: 'click', x: 500, y: 250 })
  await pointer(page, { kind: 'drag', x: 470, y: 210, to: { x: 555, y: 198 }, steps: 20, mods: { shift: true } })
  const [, , , , x2, y2] = await nodesOf(page, 'h')
  // the pointer is 43° up from the node: the handle is on the 45° line, as far out as the pointer
  expect(Math.abs((x2 - 500) - (250 - y2))).toBeLessThanOrEqual(1)
  expect(Math.abs(Math.hypot(x2 - 500, y2 - 250) - Math.hypot(55, 52))).toBeLessThanOrEqual(1)
})

test('Shift on a handle of a turned path steps the angle seen on the page, and letting go frees it', async ({ page }) => {
  await page.evaluate(() => document.getElementById('h').setAttribute('transform', 'rotate(30 450 235)'))
  const onPage = (x, y) => page.evaluate(([x, y]) => {
    const p = new DOMPoint(x, y).matrixTransform(document.getElementById('h').transform.baseVal.consolidate().matrix)
    return { x: p.x, y: p.y }
  }, [x, y])
  const handle = async () => { const n = await page.evaluate(() => document.getElementById('h').getAttribute('d').match(/-?[\d.]+/g).map(Number)); return onPage(n[4], n[5]) }
  const node = await onPage(500, 250)
  const from = await onPage(470, 210)
  const on = await onPage(450, 235)
  await edit(page, on.x, (await onPage(450, 220)).y)
  await pointer(page, { kind: 'click', x: node.x, y: node.y })
  const to = { x: node.x + 55, y: node.y - 52 }
  await pointer(page, { kind: 'down', ...from }, { kind: 'move', ...to, mods: { shift: true } })
  const held = await handle()
  expect(Math.atan2(held.y - node.y, held.x - node.x) * 180 / Math.PI).toBeCloseTo(-45, 0)
  await pointer(page, { kind: 'move', ...to }, { kind: 'up', ...to })
  const free = await handle()
  expect(Math.abs(free.x - to.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(free.y - to.y)).toBeLessThanOrEqual(1)
})

test('Shift steps an outgoing handle round the node it leaves from', async ({ page }) => {
  await edit(page, 450, 220)
  await pointer(page, { kind: 'click', x: 400, y: 250 })
  await pointer(page, { kind: 'drag', x: 430, y: 210, to: { x: 403, y: 180 }, steps: 20, mods: { shift: true } })
  const [, , x1] = await nodesOf(page, 'h')
  expect(x1).toBe(400)
})
