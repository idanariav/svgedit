import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, rotationDriftOf } from './helpers.js'

// A turned group that is resized and then turned again stays where it is (found in a drawing debug log: a flute, a long
// thin group, was turned, Shift-resized, moved, and the next turn threw it elsewhere at a steeper angle).
// - The resize release left the group `rotate(a, old centre) translate scale translate`, and the next turn re-centred the
//   rotate() on the content's new centre, which moves everything after it.
// - Shift on a corner took the width's factor for both axes: on a thin shape the width crosses zero long before the height
//   has changed much, and the shape came back as a tiny copy turned over (a half turn on top of its own).

const SVG = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer" id="layer1"><title>Layer 1</title>
  <g id="F">
    <rect x="300" y="80" width="40" height="300" fill="#a86"/>
    <ellipse cx="320" cy="140" rx="8" ry="8" fill="#333"/>
    <ellipse cx="320" cy="200" rx="8" ry="8" fill="#333"/>
  </g>
</g></svg>`

// a rotate() saved off its content's centre (what the resize release once wrote)
const DRIFTED = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer" id="layer1"><title>Layer 1</title>
  <g id="D" transform="rotate(30 0 0) matrix(1 0 0 1 100 100)"><rect x="20" y="20" width="60" height="30" fill="teal"/></g>
</g></svg>`
const load = (page, svg) => page.evaluate((s) => {
  window.svgEditor.svgCanvas.setSvgString(s)
  window.svgEditor.svgCanvas.clearSelection()
}, svg)

const select = (page, id) => page.evaluate((el) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(el)], true), id)
const angle = (page, id) => page.evaluate((el) => window.svgEditor.svgCanvas.getRotationAngle(document.getElementById(el)), id)
const centreOf = (page, sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}, sel)
/** Where the content's own centre is drawn, in client pixels, and the turn and size it is drawn with. */
const shown = (page, id) => page.evaluate((el) => {
  const g = document.getElementById(el)
  const b = g.getBBox()
  const m = g.getScreenCTM()
  const p = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(m)
  const det = m.a * m.d - m.b * m.c
  return { x: p.x, y: p.y, turn: Math.atan2(m.b, m.a) * 180 / Math.PI, det }
}, id)
const wrap = (deg) => ((deg % 360) + 540) % 360 - 180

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

/** Drags a grip by (dx, dy) client pixels, Shift held when asked. */
const dragGrip = async (page, grip, dx, dy, shift = false) => {
  const p = await centreOf(page, `#selectorGrip_resize_${grip}`)
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.move(p.x, p.y)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(p.x + dx * i / 10, p.y + dy * i / 10)
  await page.mouse.up()
  if (shift) await page.keyboard.up('Shift')
}

test.describe('a turned group resized, then turned again', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((svg) => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.setSvgString(svg)
      window.svgEditor.svgCanvas.clearSelection()
    }, SVG)
    await page.evaluate(() => window.svgEditor.commands.run('zoom_fit'))
  })

  test('a resize leaves the rotate() centred on the content', async ({ page }) => {
    await select(page, 'F')
    await turnBy(page, 40)
    await dragGrip(page, 'se', 30, 20)
    expect(await page.evaluate(() => document.getElementById('F').getAttribute('transform'))).toMatch(/^rotate\([^)]*\)( matrix\([^)]*\))?$/)
    expect(await rotationDriftOf(page, 'F')).toBeLessThan(0.01)
  })

  test('the next turn turns it about its own centre, by the drag', async ({ page }) => {
    await select(page, 'F')
    await turnBy(page, 40)
    await dragGrip(page, 'se', 30, 20)
    await dragGrip(page, 'nw', -10, 15)
    const before = await shown(page, 'F')
    await turnBy(page, 15)
    const after = await shown(page, 'F')
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1)
    expect(wrap(after.turn - before.turn)).toBeCloseTo(15, 0)
  })

  test('Shift on a corner of a thin turned shape scales it as the pointer goes along its diagonal, never over', async ({ page }) => {
    await select(page, 'F')
    await turnBy(page, 30)
    const before = await shown(page, 'F')
    const nw = await centreOf(page, '#selectorGrip_resize_nw')
    const se = await centreOf(page, '#selectorGrip_resize_se')
    // pull the corner a fifth of the way towards the opposite one, and across the short side
    const dx = (nw.x - se.x) / 5
    const dy = (nw.y - se.y) / 5
    await dragGrip(page, 'se', dx - 25, dy + 15, true)
    const after = await shown(page, 'F')
    expect(after.det).toBeGreaterThan(0) // not turned over
    expect(wrap(after.turn - before.turn)).toBeCloseTo(0, 0)
    const scale = Math.sqrt(after.det / before.det)
    expect(scale).toBeGreaterThan(0.7)
    expect(scale).toBeLessThan(0.9)
  })

  test('an angle typed for a rotate() saved off its content turns the content in place', async ({ page }) => {
    await load(page, DRIFTED)
    const before = await shown(page, 'D')
    await select(page, 'D')
    await page.evaluate(() => window.svgEditor.svgCanvas.setRotationAngle(45))
    const after = await shown(page, 'D')
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1)
    expect(await angle(page, 'D')).toBeCloseTo(45, 3)
    expect(wrap(after.turn - before.turn)).toBeCloseTo(15, 3)
    expect(await rotationDriftOf(page, 'D')).toBeLessThan(0.01)
  })
})
