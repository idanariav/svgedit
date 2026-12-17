import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A turn stays readable (core/rotation-first.ts). The selection box, the rotate handle and setRotationAngle read an
// element's rotation from its leading rotate(). A flip of a turned group used to fold the turn into a mirrored matrix(),
// and an ungroup prepended the group's matrix in front of a child's rotate(): the drawing looked right, but the box no
// longer hugged the shape and the next turn landed on top of the old one ("nested objects are thrown to other angles").

const SVG = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer" id="layer1"><title>Layer 1</title>
  <g id="P">
    <g id="C1" transform="rotate(30 140 120)"><rect id="a" x="100" y="100" width="80" height="40" fill="red"/></g>
    <g id="C2"><rect id="b" x="250" y="160" width="40" height="60" fill="blue"/></g>
  </g>
  <g id="H" transform="matrix(-0.760448 0.649399 0.649399 0.760448 237.928 237.889)"><rect x="100" y="100" width="80" height="40" fill="green"/></g>
  <g id="K" transform="matrix(1 0 0 1 0 20) rotate(-32 440 120)"><rect x="400" y="100" width="80" height="40" fill="orange"/></g>
</g></svg>`

const select = (page, id) => page.evaluate((el) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(el)], true), id)
const angle = (page, id) => page.evaluate((el) => window.svgEditor.svgCanvas.getRotationAngle(document.getElementById(el)), id)
const transform = (page, id) => page.evaluate((el) => document.getElementById(el).getAttribute('transform'), id)
/** The turn an element is drawn with on screen, in degrees (its screen matrix's first column; a mirror is taken out). */
const shownTurn = (page, id) => page.evaluate((el) => {
  const m = document.getElementById(el).getScreenCTM()
  const det = m.a * m.d - m.b * m.c
  return det < 0 ? Math.atan2(-m.b, -m.a) * 180 / Math.PI : Math.atan2(m.b, m.a) * 180 / Math.PI
}, id)
const centreOf = (page, sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}, sel)

/** Drags the rotate handle `deg` degrees clockwise about the selection box's centre. */
const turnBy = async (page, deg) => {
  const grip = await centreOf(page, '#selectorGrip_rotate')
  const n = await centreOf(page, '#selectorGrip_resize_n')
  const s = await centreOf(page, '#selectorGrip_resize_s')
  const c = { x: (n.x + s.x) / 2, y: (n.y + s.y) / 2 }
  const r = Math.hypot(grip.x - c.x, grip.y - c.y)
  const a0 = Math.atan2(grip.y - c.y, grip.x - c.x)
  await page.mouse.move(grip.x, grip.y)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) {
    const a = a0 + (deg * Math.PI / 180) * i / 10
    await page.mouse.move(c.x + r * Math.cos(a), c.y + r * Math.sin(a))
  }
  await page.mouse.up()
}

const wrap = (deg) => ((deg % 360) + 540) % 360 - 180

test.describe('a turn stays the readable rotate()', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((svg) => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.svgCanvas.setSvgString(svg)
      window.svgEditor.svgCanvas.clearSelection()
    }, SVG)
    await page.evaluate(() => window.svgEditor.commands.run('zoom_fit'))
  })

  test('a flipped turned group keeps its turn, negated, and turns on from it', async ({ page }) => {
    await select(page, 'P')
    await turnBy(page, 20)
    const turned = await angle(page, 'P')
    expect(turned).toBeGreaterThan(15)

    await page.evaluate(() => window.svgEditor.commands.run('flip_horizontal'))
    expect(await transform(page, 'P')).toMatch(/^rotate\(/)
    expect(await angle(page, 'P')).toBeCloseTo(-turned, 3)

    await turnBy(page, 10)
    expect(await angle(page, 'P')).toBeCloseTo(-turned + 10, 0)
  })

  test('an ungroup leaves each child its whole turn as its leading rotate()', async ({ page }) => {
    await select(page, 'P')
    await turnBy(page, 20)
    const turned = await angle(page, 'P')
    await page.evaluate(() => window.svgEditor.commands.run('flip_horizontal'))
    await page.evaluate(() => window.svgEditor.commands.run('tool_ungroup'))

    // mirrored: the child's own 30° and the group's turn both change sign
    expect(await angle(page, 'C1')).toBeCloseTo(-(turned + 30), 2)
    expect(await angle(page, 'C2')).toBeCloseTo(-turned, 2)

    const before = await shownTurn(page, 'a')
    await select(page, 'C1')
    await turnBy(page, 10)
    expect(wrap(await shownTurn(page, 'a') - before)).toBeCloseTo(10, 0)
  })

  for (const id of ['H', 'K']) {
    test(`a turn saved where the editor cannot read it (${id}) turns by the drag, without a jump`, async ({ page }) => {
      const before = await shownTurn(page, id)
      const undoSize = () => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
      const stepsBefore = await undoSize()
      await select(page, id)
      await turnBy(page, 10)
      expect(wrap(await shownTurn(page, id) - before)).toBeCloseTo(10, 0)
      // the rotate gesture restated it rotation-first
      expect(await transform(page, id)).toMatch(/^rotate\(/)
      // the restating is part of the turn's one undo step
      expect(await undoSize()).toBe(stepsBefore + 1)
    })
  }

  test('a press beside the handle\'s middle does not snap the shape to the pointer', async ({ page }) => {
    await select(page, 'C2')
    const grip = await centreOf(page, '#selectorGrip_rotate')
    await page.mouse.move(grip.x + 3, grip.y)
    await page.mouse.down()
    await page.mouse.move(grip.x + 3, grip.y + 1)
    await page.mouse.up()
    expect(Math.abs(await angle(page, 'C2'))).toBeLessThan(2)
  })
})
