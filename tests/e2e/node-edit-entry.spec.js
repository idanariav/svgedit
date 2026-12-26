import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Looking at a path's nodes is not editing it. The node editor reads lines and cubics, but that reading is written to the
// drawing only by a real edit, as one undo step back to what the path was.

// shorthands, a quadratic, an arc and a bare `z`: everything the node editor has to restate to read it
const D = 'M260,300C260,180 380,180 380,260S320,320 300,300Q290,290 280,300A10,10 0 0 1 270,310z'

const state = (page) => page.evaluate(() => {
  const el = document.getElementById('S')
  const c = window.svgEditor.svgCanvas
  return { d: el.getAttribute('d'), transform: el.getAttribute('transform'), undo: c.undoMgr.getUndoStackSize() }
})
const load = (page, attrs = '', d = D) => page.evaluate(([d, attrs]) => window.svgEditor.loadSvgString(
  `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title><path id="S" d="${d}" fill="#6a6" ${attrs}/></g></svg>`
), [d, attrs])
const enter = (page) => page.evaluate(() => window.svgEditor.svgCanvas.pathActions.toEditMode(document.getElementById('S')))
const leave = (page) => page.evaluate(() => window.svgEditor.svgCanvas.pathActions.toSelectMode())
const at = async (page, id) => {
  const box = await page.locator(`#${id}`).boundingBox()
  return [box.x + box.width / 2, box.y + box.height / 2]
}
const press = async (page, id, by = 0) => {
  const [x, y] = await at(page, id)
  await page.mouse.move(x, y)
  await page.mouse.down()
  if (by) await page.mouse.move(x + by, y + by, { steps: 4 })
  await page.mouse.up()
}

test.describe('node editing: entry writes nothing', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  test('entering, pressing a node, a handle, and leaving keep the path as it was', async ({ page }) => {
    await load(page)
    const before = await state(page)
    await enter(page)
    expect(await state(page)).toEqual(before)
    await press(page, 'pathpointgrip_1')
    expect(await state(page)).toEqual(before)
    // a handle of the selected node, linked to its partner: pressing it moves neither
    await press(page, 'ctrlpointgrip_1c2')
    expect(await state(page)).toEqual(before)
    await leave(page)
    expect(await state(page)).toEqual(before)
  })

  test('the first edit is one undo step, and undo gives the path back exactly', async ({ page }) => {
    await load(page)
    const before = await state(page)
    await enter(page)
    await press(page, 'pathpointgrip_1', 30)
    const edited = await state(page)
    expect(edited.d).not.toBe(before.d)
    expect(edited.undo).toBe(before.undo + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect((await state(page)).d).toBe(before.d)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect((await state(page)).d).toBe(edited.d)
  })

  for (const command of ['clonePathNode', 'deletePathNode', 'opencloseSubPath', 'cornerSelectedNodes', 'addAnchorPoints', 'toggle']) {
    test(`${command} on a path just entered: one step, and undo gives the path back`, async ({ page }) => {
      await load(page)
      const before = await state(page)
      await enter(page)
      await press(page, 'pathpointgrip_1')
      await page.evaluate((command) => {
        const p = window.svgEditor.svgCanvas.pathActions
        if (command === 'toggle') p.setSegType(null)
        else p[command]()
      }, command)
      const edited = await state(page)
      expect(edited.d).not.toBe(before.d)
      expect(edited.undo).toBe(before.undo + 1)
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect((await state(page)).d).toBe(before.d)
    })
  }

  test('a path turned about an off-centre point is not moved by looking at its nodes', async ({ page }) => {
    await load(page, 'transform="rotate(20 100 100)"')
    const before = await state(page)
    await enter(page)
    await leave(page)
    expect(await state(page)).toEqual(before)
  })
})

test.describe('node editing: a press is a drag only once it travels (core/pointer-intent.ts)', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  for (const [grip, what] of [['pathpointgrip_1', 'node'], ['ctrlpointgrip_1c2', 'handle']]) {
    for (const snapping of [false, true]) {
      test(`a 2 px wobble on a ${what} edits nothing${snapping ? ', grid snapping on' : ''}`, async ({ page }) => {
        await load(page)
        await page.evaluate((on) => window.svgEditor.setConfig({ gridSnapping: on, snappingStep: 25 }), snapping)
        const before = await state(page)
        await enter(page)
        await press(page, 'pathpointgrip_1')
        await press(page, grip, 2)
        expect(await state(page)).toEqual(before)
      })
    }
  }

  test('past the threshold the node follows the whole drag, from where it was pressed', async ({ page }) => {
    await load(page)
    await enter(page)
    const [x, y] = await at(page, 'pathpointgrip_1')
    await press(page, 'pathpointgrip_1', 6)
    const [nx, ny] = await at(page, 'pathpointgrip_1')
    expect([Math.round(nx - x), Math.round(ny - y)]).toEqual([6, 6])
  })
})
