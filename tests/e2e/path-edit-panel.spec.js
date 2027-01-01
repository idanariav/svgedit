import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The node-editing panel's actions, and which path they reach.

const at = async (page, id) => {
  const box = await page.locator(`#${id}`).boundingBox()
  return [box.x + box.width / 2, box.y + box.height / 2]
}
/** Draw a path with the canvas' next id and enter its nodes; returns the id. */
const addPath = (page, d, attr = {}) => page.evaluate(([d, attr]) => {
  const c = window.svgEditor.svgCanvas
  c.setMode('select')
  const el = c.addSVGElementsFromJson({ element: 'path', attr: { id: c.getNextId(), d, fill: 'none', stroke: '#000000', ...attr } })
  c.selectOnly([el], true)
  c.pathActions.toEditMode(el)
  return el.id
}, [d, attr])
const dOf = (page, id) => page.evaluate((id) => document.getElementById(id).getAttribute('d'), id)
const newImage = async (page) => {
  await page.evaluate(() => {
    window.svgEditor.svgCanvas.getSvgContent().append(document.createComment('before new'))
    window.svgEditor.commands.run('tool_clear')
  })
  await page.getByRole('button', { name: 'Ok' }).click()
  await page.waitForFunction(() => !window.svgEditor.svgCanvas.getSvgContent().innerHTML.includes('before new'))
}
const pick = (page, nodes) => page.evaluate((nodes) => {
  const path = window.svgEditor.svgCanvas.pathActions.current()
  path.clearSelection()
  path.addPtsToSelection(nodes)
}, nodes)
const run = (page, id) => page.evaluate((id) => { window.svgEditor.commands.run(id) }, id)
const undo = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
/** Where the anchors at the ends of the given segments show, in the drawing's coordinates. */
const shown = (page, id, segs) => page.evaluate(([id, segs]) => {
  const c = window.svgEditor.svgCanvas
  const el = document.getElementById(id)
  const m = c.getSvgContent().getScreenCTM().inverse().multiply(el.getScreenCTM())
  return segs.map((i) => {
    const seg = el.pathSegList.getItem(i)
    const p = new DOMPoint(seg.x, seg.y).matrixTransform(m)
    return [p.x, p.y]
  })
}, [id, segs])

test.describe('node editing panel', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  test('a path that takes a discarded drawing’s id has its own nodes', async ({ page }) => {
    const first = await addPath(page, 'M100,100L200,100L200,200')
    await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.toSelectMode())
    await newImage(page)
    const second = await addPath(page, 'M300,300L400,300L400,400')
    expect(second).toBe(first)

    const [x, y] = await at(page, 'pathpointgrip_1')
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 30, y + 30, { steps: 5 })
    await page.mouse.up()
    expect(await dOf(page, second)).not.toBe('M300,300L400,300L400,400')
    await undo(page)
    expect(await dOf(page, second)).toBe('M300,300L400,300L400,400')
  })

  for (const [name, axis, coord] of [['horizontal', 'path_average_h', 1], ['vertical', 'path_average_v', 0]]) {
    test(`Average ${name} lines the nodes of a turned path in a turned group up as drawn`, async ({ page }) => {
      const id = await page.evaluate(() => {
        const c = window.svgEditor.svgCanvas
        const g = c.addSVGElementsFromJson({ element: 'g', attr: { id: 'g1', transform: 'rotate(30 175 150) scale(1.2 0.8)' } })
        const el = c.addSVGElementsFromJson({ element: 'path', attr: { id: 'p1', d: 'M100,100L200,130L250,200', fill: 'none', stroke: '#000000', transform: 'rotate(45 175 150)' } })
        g.append(el)
        c.pathActions.toEditMode(el)
        return el.id
      })
      await pick(page, [1, 2])
      const before = await shown(page, id, [0, 1, 2])
      await run(page, axis)
      const after = await shown(page, id, [0, 1, 2])
      expect(after[1][coord]).toBeCloseTo(after[2][coord], 2)
      expect(after[1][coord]).toBeCloseTo((before[1][coord] + before[2][coord]) / 2, 2)
      // nothing moves along the other axis, and the node left out does not move at all
      expect(after[1][1 - coord]).toBeCloseTo(before[1][1 - coord], 2)
      expect(after[2][1 - coord]).toBeCloseTo(before[2][1 - coord], 2)
      expect(after[0][coord]).toBeCloseTo(before[0][coord], 2)
      await undo(page)
      expect(await dOf(page, id)).toBe('M100,100L200,130L250,200')
    })
  }

  test('closing a path that already ends on its start adds no second node there', async ({ page }) => {
    const d = 'M100,100L200,100L200,200L100,100'
    const id = await addPath(page, d)
    await pick(page, [2])
    await run(page, 'tool_openclose_path')
    const segs = () => page.evaluate((id) => document.getElementById(id).pathSegList.numberOfItems, id)
    expect(await segs()).toBe(5) // M L L L Z
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.getNodePoint())).toMatchObject({ x: 100, y: 100 })
    await undo(page)
    expect(await dOf(page, id)).toBe(d)
  })

  test('closing a subpath before another one leaves a node selected, not the Z', async ({ page }) => {
    const id = await addPath(page, 'M10,10L50,10L50,50M100,100L200,100L200,200')
    await pick(page, [1])
    await run(page, 'tool_openclose_path')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.pathActions.getNodePoint())).toMatchObject({ x: 10, y: 10 })
    expect(await dOf(page, id)).toMatch(/^M ?10[ ,]10.*Z ?M/i)
  })
})
