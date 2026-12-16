import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The snap engine (core/snap.ts) across the gestures: a resize lands the moved edge on another object, a drag inside a group
// snaps to the group's other children, Align / Distribute space objects by value, and the options are respected.

const head = '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>'
const load = (page, body) => page.evaluate((svg) => {
  window.svgEditor.svgCanvas.setSvgString(svg)
  window.svgEditor.svgCanvas.clearSelection()
}, `${head}${body}</g></svg>`)

const drag = async (page, from, to) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8)
  await page.mouse.up()
}

const gripCentre = (page, dir) => page.evaluate((d) => {
  const r = document.querySelector(`#selectorGrip_resize_${d}`).getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}, dir)

const select = (page, ids) => page.evaluate((list) => window.svgEditor.svgCanvas.selectOnly(list.map((id) => document.getElementById(id)), true), ids)
const box = (page, id) => page.evaluate((i) => {
  const b = window.svgEditor.svgCanvas.getStrokedBBoxDefaultVisible([document.getElementById(i)])
  return { x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, w: Math.round(b.width * 100) / 100, h: Math.round(b.height * 100) / 100 }
}, id)

test.describe('snap engine', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
  })

  test('a resize lands the dragged edge on another object\'s edge', async ({ page }) => {
    await load(page, '<rect id="a" x="100" y="100" width="100" height="50" fill="red" stroke="none"/>' +
      '<rect id="ref" x="300" y="300" width="50" height="50" fill="blue"/>')
    await select(page, ['a'])
    const g = await gripCentre(page, 'e')
    const zoom = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
    // the right edge is at 200; ask for 296 (4 short of the reference's left edge at 300)
    await drag(page, g, { x: g.x + 96 * zoom, y: g.y })
    const b = await box(page, 'a')
    expect(b.x + b.w).toBeCloseTo(300, 0)
  })

  test('with the master switch off a resize is free', async ({ page }) => {
    await load(page, '<rect id="a" x="100" y="100" width="100" height="50" fill="red" stroke="none"/>' +
      '<rect id="ref" x="300" y="300" width="50" height="50" fill="blue"/>')
    await page.evaluate(() => { window.svgEditor.setConfig({ smartSnapping: false }); window.svgEditor.svgCanvas.setConfig({ smartSnapping: false }) })
    await select(page, ['a'])
    const g = await gripCentre(page, 'e')
    const zoom = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
    await drag(page, g, { x: g.x + 96 * zoom, y: g.y })
    const b = await box(page, 'a')
    expect(b.x + b.w).toBeCloseTo(296, 0)
  })

  test('a drag inside an edited group snaps to the group\'s other children', async ({ page }) => {
    await load(page, '<g id="grp" transform="translate(50 20)"><rect id="a" x="0" y="0" width="40" height="40" fill="red"/>' +
      '<rect id="b" x="200" y="0" width="40" height="40" fill="blue"/></g>')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setContext(document.getElementById('grp'))
      c.selectOnly([document.getElementById('a')], true)
    })
    // in the group's own coordinates a is 0..40 and b starts at 200: dragging a by 157 would put its right edge at 197,
    // three short of b's edge. Press it where it is on screen (entering a group scrolls the canvas).
    const at = await page.evaluate(() => {
      const e = document.getElementById('a')
      e.scrollIntoView({ block: 'center', inline: 'center' })
      const r = e.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, zoom: window.svgEditor.svgCanvas.getZoom() }
    })
    await drag(page, at, { x: at.x + 157 * at.zoom, y: at.y })
    const x = await page.evaluate(() => { const e = document.getElementById('a'); return Number(e.getAttribute('x')) })
    expect(x + 40).toBeCloseTo(200, 0)
  })

  test('distribute by a gap value spaces the objects from the first one', async ({ page }) => {
    await load(page, '<rect id="a" x="10" y="10" width="20" height="20"/><rect id="b" x="100" y="50" width="30" height="20"/>' +
      '<rect id="c" x="300" y="90" width="10" height="20"/>')
    await select(page, ['a', 'b', 'c'])
    await page.evaluate(() => window.svgEditor.svgCanvas.alignSelectedElements('dh', 'selected', { spacing: 15 }))
    const [a, b, c] = [await box(page, 'a'), await box(page, 'b'), await box(page, 'c')]
    expect(a.x).toBe(10)
    expect(b.x - (a.x + a.w)).toBeCloseTo(15)
    expect(c.x - (b.x + b.w)).toBeCloseTo(15)
  })

  test('distribute centres keeps the first and last and spaces the centres equally', async ({ page }) => {
    await load(page, '<rect id="a" x="0" y="0" width="20" height="20"/><rect id="b" x="40" y="0" width="60" height="20"/>' +
      '<rect id="c" x="300" y="0" width="20" height="20"/>')
    await select(page, ['a', 'b', 'c'])
    await page.evaluate(() => window.svgEditor.commands.run('distribute_hcenter'))
    const [a, b, c] = [await box(page, 'a'), await box(page, 'b'), await box(page, 'c')]
    expect(a.x).toBe(0)
    expect(c.x).toBe(300)
    expect(b.x + b.w / 2).toBeCloseTo(160)
  })

  test('the snapping options reach the engine', async ({ page }) => {
    await load(page, '<rect id="a" x="0" y="0" width="10" height="10"/>')
    await page.evaluate(() => window.svgEditor.setConfig({ snapTolerance: 20, snapPaths: true, snapAngles: '30-60', pixelSnapping: true }))
    const s = await page.evaluate(() => window.svgEditor.svgCanvas.snap.settings())
    expect(s).toMatchObject({ tolerance: 20, paths: true, angles: '30-60', pixel: { draw: true, move: true, scale: true } })
  })
})
