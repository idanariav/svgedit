import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A press on a shape is a click until it moves DRAG_PX screen pixels (core/pointer-intent.ts): a wobble under that must
// leave the drawing as it was. The drag used to set itself up on the first mouse-move (collapsing the transform into one
// matrix, putting an identity translate in front) and bake on any release that was not exactly where the press was: a
// 1px wobble pushed a "position" undo step, saved a stray matrix(1 0 0 1 0 0), and baked a turned text's matrix as a
// scale. And a drag of a turned text (no drag plan: the legacy bake) dropped its turn and shrank its font by the cosine.

const SVG = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
<defs><rect id="sym" width="60" height="30" fill="green"/></defs>
<g class="layer"><title>Layer 1</title>
  <text id="tr" x="60" y="80" font-size="40" transform="translate(10 5) rotate(15 113.9 66.5)">Hello</text>
  <text id="mat" x="60" y="200" font-size="40" transform="matrix(0.965926 0.258819 -0.258819 0.965926 40 -30)">Hello</text>
  <text id="sr" x="60" y="300" font-size="40" transform="scale(1.2) rotate(15 113.9 286.5)">Hello</text>
  <text id="ts" x="300" y="80" font-size="40" transform="translate(10 5) rotate(15 330 80)"><tspan x="300" y="80">Hel</tspan><tspan x="300" y="120">lo</tspan></text>
  <use id="u" href="#sym" x="300" y="300" transform="translate(10 5) rotate(15 330 315)"/>
  <text id="plain" x="450" y="80" font-size="40">Hello</text>
  <g id="grp" transform="matrix(0.8 0 0 0.8 50 40)"><rect x="500" y="300" width="80" height="60" fill="red"/></g>
</g></svg>`

/** Where an element's box centre is drawn, in document coordinates, and how big its box is drawn. */
const placed = (page, id) => page.evaluate((el) => {
  const elem = document.getElementById(el)
  const m = window.svgEditor.svgCanvas.getSvgContent().getScreenCTM().inverse().multiply(elem.getScreenCTM())
  const b = elem.getBBox()
  const p = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(m)
  return { x: p.x, y: p.y, w: Math.hypot(m.a, m.b) * b.width, h: Math.hypot(m.c, m.d) * b.height, turn: Math.atan2(m.b, m.a) * 180 / Math.PI }
}, id)

/** A press at the centre of `id`, moved by `steps` (each `[dx, dy]` in screen px), released at the last. */
const press = (page, id, steps) => page.evaluate(async ({ el, steps }) => {
  const canvas = window.svgEditor.svgCanvas
  const z = canvas.getZoom()
  const bb = canvas.getStrokedBBox([document.getElementById(el)])
  const at = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }
  const to = steps.map(([dx, dy]) => ({ x: at.x + dx / z, y: at.y + dy / z }))
  const last = to[to.length - 1] ?? at
  await window.svgEditor.automation.pointer([
    { kind: 'down', ...at, space: 'doc' },
    ...to.map((p) => ({ kind: 'move', ...p, space: 'doc' })),
    { kind: 'up', ...last, space: 'doc' }
  ])
}, { el: id, steps })

const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
const attrs = (page, id) => page.evaluate((el) => {
  const elem = document.getElementById(el)
  return Object.fromEntries(Array.from(elem.attributes, (a) => [a.name, a.value]))
}, id)

test.describe('a press under the drag threshold, and a drag of a turned shape', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((svg) => {
      // no snapping: the drag must land exactly where the pointer took it
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.svgCanvas.setSvgString(svg)
      window.svgEditor.svgCanvas.clearSelection()
    }, SVG)
  })

  for (const id of ['tr', 'mat', 'plain', 'grp']) {
    for (const [name, steps] of [['1px', [[1, 0]]], ['3px', [[2, 2]]], ['1px and back', [[1, 0], [0, 0]]]]) {
      test(`a ${name} wobble on #${id} changes nothing`, async ({ page }) => {
        const before = await attrs(page, id)
        const undo = await undoSize(page)
        await press(page, id, steps)
        expect(await attrs(page, id)).toEqual(before)
        expect(await undoSize(page)).toBe(undo)
        expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id))).toEqual([id])
      })
    }
  }

  test('a 1px wobble inside the box of a multi-selection moves nothing', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly(['grp', 'plain'].map((id) => document.getElementById(id)))
    })
    const before = [await attrs(page, 'grp'), await attrs(page, 'plain')]
    const undo = await undoSize(page)
    // empty canvas between the two, inside the selection box
    await page.evaluate(async () => {
      const z = window.svgEditor.svgCanvas.getZoom()
      await window.svgEditor.automation.pointer([
        { kind: 'down', x: 470, y: 200, space: 'doc' }, { kind: 'move', x: 470 + 1 / z, y: 200, space: 'doc' },
        { kind: 'up', x: 470 + 1 / z, y: 200, space: 'doc' }
      ])
    })
    expect([await attrs(page, 'grp'), await attrs(page, 'plain')]).toEqual(before)
    expect(await undoSize(page)).toBe(undo)
  })

  for (const id of ['tr', 'mat', 'sr', 'ts', 'u']) {
    test(`a drag of turned #${id} moves it by the drag and keeps its turn and size, in one undo step`, async ({ page }) => {
      const transform0 = (await attrs(page, id)).transform
      const before = await placed(page, id)
      const undo = await undoSize(page)
      const z = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
      await press(page, id, [[5 * z, 0], [10 * z, 0]])
      const after = await placed(page, id)
      expect(after.x - before.x).toBeCloseTo(10, 1)
      expect(after.y - before.y).toBeCloseTo(0, 1)
      expect(after.w).toBeCloseTo(before.w, 1)
      expect(after.h).toBeCloseTo(before.h, 1)
      expect(after.turn).toBeCloseTo(before.turn, 2)
      // the turn is readable: the editor reads it from the leading rotate()
      expect(await page.evaluate((el) => window.svgEditor.svgCanvas.getRotationAngle(document.getElementById(el)), id)).toBeCloseTo(15, 2)
      if (id !== 'u') expect((await attrs(page, id))['font-size']).toBe('40')
      expect(await undoSize(page)).toBe(undo + 1)
      await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
      expect((await attrs(page, id)).transform).toBe(transform0)
    })
  }
})
