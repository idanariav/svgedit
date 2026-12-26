import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Dragging a path's outline in node editing (core/path-segment-drag.ts): a curve bends so the grabbed point follows the
// pointer, a straight segment moves with its two nodes, a click does nothing.

const load = async (page, d, attrs = '') => {
  await page.evaluate(([d, attrs]) => window.svgEditor.loadSvgString(
    `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title><path id="S" d="${d}" fill="#6a6" stroke="#000" ${attrs}/></g></svg>`
  ), [d, attrs])
  await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.toEditMode(document.getElementById('S')))
}
const state = (page) => page.evaluate(() => ({
  d: document.getElementById('S').getAttribute('d'),
  undo: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize(),
  mode: window.svgEditor.svgCanvas.getMode()
}))
/** The numbers of the path data, rounded. */
const numbers = async (page) => (await state(page)).d.match(/-?\d+(\.\d+)?/g).map((n) => Math.round(Number(n)))
/** Where a point of the path's own space is on screen. */
const onScreen = (page, x, y) => page.evaluate(([x, y]) => {
  const p = new DOMPoint(x, y).matrixTransform(document.getElementById('S').getScreenCTM())
  return [p.x, p.y]
}, [x, y])
const drag = async (page, [x, y], dx, dy) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 5 })
  await page.mouse.up()
}
/** B(0.5) of the first cubic of `M … C …` path data. */
const middle = async (page) => {
  const n = (await state(page)).d.match(/-?\d+(\.\d+)?/g).map(Number)
  return [0, 1].map((i) => (n[i] + 3 * n[2 + i] + 3 * n[4 + i] + n[6 + i]) / 8)
}

const ARCH = 'M100,300 C150,100 350,100 400,300 L400,400'

test.describe('node editing: dragging the outline', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  test('a curve bends so the grabbed point follows the pointer, in one undo step', async ({ page }) => {
    await load(page, ARCH)
    const before = await state(page)
    await drag(page, await onScreen(page, 250, 150), 0, 40)
    // the anchors stay, both handles move by 40 / 0.75
    expect(await numbers(page)).toEqual([100, 300, 150, 153, 350, 153, 400, 300, 400, 400])
    expect((await state(page)).undo).toBe(before.undo + 1)
    expect((await state(page)).mode).toBe('pathedit')
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect((await state(page)).d).toBe(before.d)
  })

  test('a straight segment moves with its two nodes', async ({ page }) => {
    await load(page, ARCH)
    await drag(page, await onScreen(page, 400, 350), 30, 0)
    // the curve's handle at the shared node moves with it
    expect(await numbers(page)).toEqual([100, 300, 150, 100, 380, 100, 430, 300, 430, 400])
  })

  test('a click on the outline, a wobble, and a drag over the fill edit nothing', async ({ page }) => {
    await load(page, ARCH)
    const before = await state(page)
    await drag(page, await onScreen(page, 250, 150), 0, 0)
    await drag(page, await onScreen(page, 250, 150), 2, 1)
    await drag(page, await onScreen(page, 250, 250), 40, 0)
    expect(await state(page)).toEqual(before)
  })

  test('a smooth node stays smooth: the handle across it turns, keeping its length', async ({ page }) => {
    await load(page, 'M100,200 C100,150 150,100 200,100 C250,100 300,150 300,200')
    await drag(page, await onScreen(page, 131.25, 131.25), 0, 30)
    const n = (await state(page)).d.match(/-?\d+(\.\d+)?/g).map(Number)
    const [inH, node, outH] = [[n[4], n[5]], [n[6], n[7]], [n[8], n[9]]]
    expect(node).toEqual([200, 100])
    const a = [inH[0] - node[0], inH[1] - node[1]]
    const b = [outH[0] - node[0], outH[1] - node[1]]
    expect(Math.abs(a[0] * b[1] - a[1] * b[0])).toBeLessThan(1)
    expect(Math.hypot(...b)).toBeCloseTo(50, 0)
    expect(Math.abs(b[1])).toBeGreaterThan(5)
  })

  test('the closing segment of a closed path bends, and its corner stays a corner', async ({ page }) => {
    await load(page, 'M100,100 L300,100 L300,300 C250,300 100,250 100,100 Z')
    await drag(page, await onScreen(page, 181.25, 256.25), -20, 20)
    const n = await numbers(page)
    expect(n.slice(0, 6)).toEqual([100, 100, 300, 100, 300, 300])
    expect(n.slice(6)).toEqual([223, 327, 73, 277, 100, 100])
  })

  test('on a turned path, zoomed, the grabbed point still follows the pointer', async ({ page }) => {
    await load(page, ARCH, 'transform="rotate(30 250 250)"')
    await page.evaluate(() => { window.svgEditor.svgCanvas.setZoom(2); window.svgEditor.updateCanvas(); window.svgEditor.svgCanvas.pathActions.zoomChange() })
    await page.locator('#S').scrollIntoViewIfNeeded()
    const from = await onScreen(page, 250, 150)
    await drag(page, from, 30, 20)
    const to = await onScreen(page, ...await middle(page))
    expect(Math.abs(to[0] - from[0] - 30)).toBeLessThan(1.5)
    expect(Math.abs(to[1] - from[1] - 20)).toBeLessThan(1.5)
  })
})

test.describe('node editing: the outline says it can be dragged', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  const hint = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getCursorHint())
  /** The CSS cursor of whatever is under the point. */
  const cursorAt = (page, [x, y]) => page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, [x, y])
  const hover = async (page, at) => { await page.mouse.move(...at) }

  test('over the outline the pointer is the reshape cursor, elsewhere and on a node it is not', async ({ page }) => {
    await load(page, ARCH)
    const outline = await onScreen(page, 250, 150)
    await hover(page, outline)
    expect(await hint(page)).toBe('reshape')
    expect(await cursorAt(page, outline)).toContain('url(')
    for (const [x, y] of [[250, 250], [100, 300], [30, 30]]) { // the fill, a node, empty canvas
      await hover(page, await onScreen(page, x, y))
      expect(await hint(page), `at ${x},${y}`).toBeNull()
    }
    await hover(page, outline)
    await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.toSelectMode())
    expect(await hint(page)).toBeNull()
  })

  test('a thin unfilled outline is grabbed within a few pixels of it', async ({ page }) => {
    await load(page, ARCH)
    await page.evaluate(() => { const el = document.getElementById('S'); el.setAttribute('fill', 'none'); el.setAttribute('stroke-width', '1') })
    const [x, y] = await onScreen(page, 250, 150)
    await hover(page, [x, y - 5])
    expect(await hint(page)).toBe('reshape')
    await drag(page, [x, y - 5], 0, 40)
    expect((await numbers(page)).slice(2, 6)).toEqual([150, 153, 350, 153])
    // and a click that near is still only a click
    const before = await state(page)
    const [mx, my] = await onScreen(page, 250, 190)
    await page.mouse.click(mx, my - 5)
    expect(await state(page)).toEqual(before)
  })
})
