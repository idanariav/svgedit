import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A live effect is computed again from its source, in the source's own axes: a mirror, turn or skew baked into the source
// gives another shape than the one on screen (a mirrored distortion jumped back on release). Those stay on the transform.
test.describe('Live effects under a mirror, turn or skew', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <rect id="shape" x="250" y="150" width="100" height="80" fill="#1e3a8a"/>
      </g>
    </svg>`)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('shape')], true)
      c.applyLiveEffects([{ name: 'perspective', params: { topLeftX: 0.4 } }])
    })
  })

  // What is drawn, in the layer's units: the ends of the top and bottom edges, and the box
  const drawn = (page) => page.evaluate(() => {
    const el = document.getElementById('shape')
    const m = el.parentNode.getScreenCTM().inverse().multiply(el.getScreenCTM())
    const length = el.getTotalLength()
    const pts = []
    for (let at = 0; at <= length; at += 0.5) pts.push(el.getPointAtLength(at).matrixTransform(m))
    const ys = pts.map((p) => p.y)
    const row = (y) => {
      const xs = pts.filter((p) => Math.abs(p.y - y) < 0.5).map((p) => p.x)
      return [Math.min(...xs), Math.max(...xs)]
    }
    return [...row(Math.min(...ys)), ...row(Math.max(...ys)), Math.min(...ys), Math.max(...ys)].map(Math.round)
  })

  const dragPastWestSide = async (page) => {
    const grip = await page.locator('#selectorGrip_resize_e').boundingBox()
    const box = await page.locator('#shape').boundingBox()
    const x = grip.x + grip.width / 2
    const y = grip.y + grip.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 2 * box.width, y, { steps: 8 })
  }

  for (const [name, turn] of [['an upright', null], ['a turned', 30]]) {
    test(`${name} distorted shape resized past its other side is left as the drag showed it`, async ({ page }) => {
      if (turn) await page.evaluate((angle) => window.svgEditor.svgCanvas.setRotationAngle(angle), turn)
      const before = await drawn(page)
      await dragPastWestSide(page)
      const during = await drawn(page)
      expect(during).not.toEqual(before)
      await page.mouse.up()
      expect(await drawn(page)).toEqual(during)
      // and it is still a live effect
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.reconcileLiveEffects(document.getElementById('shape')))).toBe(true)
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect(await drawn(page)).toEqual(before)
    })
  }

  test('a flipped distorted shape keeps its look through a later drag and nudge', async ({ page }) => {
    await dragPastWestSide(page)
    await page.mouse.up()
    const flipped = await drawn(page)
    const moved = (dx, dy) => flipped.map((v, i) => v + (i < 4 ? dx : dy))
    await page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements([10], [20]))
    expect(await drawn(page)).toEqual(moved(10, 20))
    const box = await page.locator('#shape').boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 5 })
    await page.mouse.up()
    const zoom = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
    expect(await drawn(page)).toEqual(moved(10 + Math.round(30 / zoom), 20))
  })

  test('a distorted shape with a width stroke is flipped whole', async ({ page }) => {
    await page.evaluate(() => {
      const el = document.getElementById('shape')
      el.setAttribute('fill', 'none')
      el.setAttribute('stroke', '#ff0000')
      el.setAttribute('stroke-width', '6')
      window.svgEditor.svgCanvas.applyWidthProfile([[0, 0, 0], [0.5, 1, 1], [1, 0, 0]])
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.isLiveStacked(document.getElementById('shape')))).toBe(true)
    await dragPastWestSide(page)
    const during = await drawn(page)
    await page.mouse.up()
    expect(await drawn(page)).toEqual(during)
  })

  test('Transform Each reflects the distortion with the shape', async ({ page }) => {
    const [topL, topR, bottomL, bottomR, top, bottom] = await drawn(page)
    await page.evaluate(() => {
      window.svgEditor.commands.run('tool_transform_each')
      const root = document.querySelector('se-params-dialog').shadowRoot
      const box = root.querySelector('#pd_reflectX')
      box.checked = true
      box.dispatchEvent(new Event('input', { bubbles: true }))
      root.querySelector('#pd_ok').click()
    })
    const sum = bottomL + bottomR // twice the mirror line
    expect(await drawn(page)).toEqual([sum - topR, sum - topL, bottomL, bottomR, top, bottom])
  })
})
