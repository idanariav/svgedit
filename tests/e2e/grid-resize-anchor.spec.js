import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// With grid snapping on, a single shape's resize once snapped the box it measured the scale by (left, top, width, height),
// not only the drag: the fixed corner of a turned shape slid, a 4 px shape could not be resized and a 6 px one jumped.

const load = async (page, body) => {
  await page.evaluate((svg) => {
    window.svgEditor.svgCanvas.setSvgString(svg)
    window.svgEditor.svgCanvas.clearSelection()
    window.svgEditor.svgCanvas.selectOnly([document.getElementById('r')], true)
  }, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>${body}</g></svg>`)
}

const dragGrip = async (page, dir, dx, dy) => {
  const g = await page.evaluate((d) => {
    const r = document.querySelector(`#selectorGrip_resize_${d}`).getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, dir)
  await page.mouse.move(g.x, g.y)
  await page.mouse.down()
  await page.mouse.move(g.x + dx, g.y + dy, { steps: 8 })
  await page.mouse.up()
}

/** The top-left corner of the rect where it is drawn, and its size. */
const rect = (page) => page.evaluate(() => {
  const el = document.getElementById('r')
  const m = el.parentNode.getScreenCTM().inverse().multiply(el.getScreenCTM())
  const { x, y, width, height } = el.getBBox()
  return { x: +(m.a * x + m.c * y + m.e).toFixed(1), y: +(m.b * x + m.d * y + m.f).toFixed(1), width, height }
})

test.describe('resize with grid snapping', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: true, snappingStep: 10 }))
  })

  for (const [name, turn] of [['a turned', ' transform="rotate(30 244.5 180.5)"'], ['an off-grid', '']]) {
    test(`${name} shape keeps its opposite corner`, async ({ page }) => {
      await load(page, `<rect id="r" x="203" y="157" width="83" height="47" fill="red"${turn}/>`)
      const before = await rect(page)
      await dragGrip(page, 'se', 40, 30)
      const after = await rect(page)
      expect([after.x, after.y]).toEqual([before.x, before.y])
      expect(after.width).toBeGreaterThan(before.width)
    })
  }

  for (const height of [4, 6]) {
    test(`a shape ${height} px high grows by the snapped drag`, async ({ page }) => {
      await load(page, `<rect id="r" x="200" y="160" width="80" height="${height}" fill="red"/>`)
      await dragGrip(page, 's', 0, 40)
      expect((await rect(page)).height).toBeCloseTo(height + 40, 3)
    })
  }

  test('a shape on the grid resizes to the grid', async ({ page }) => {
    await load(page, '<rect id="r" x="200" y="160" width="80" height="40" fill="red"/>')
    await dragGrip(page, 'se', 43, 28)
    expect(await rect(page)).toEqual({ x: 200, y: 160, width: 120, height: 70 })
  })
})
