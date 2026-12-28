// A shape's clip, mask and filter stay on what the Cutter, Segment and Offset make of it, in the shape's own frame.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

/** A 200×100 rect showing only its left half (the clip is stated in the rect's own coordinates), inside a moved group. */
const DRAWING = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><defs>
  <clipPath id="cp" clipPathUnits="userSpaceOnUse"><rect x="0" y="0" width="100" height="100"/></clipPath>
  <filter id="box_blur"><feGaussianBlur stdDeviation="1"/></filter></defs>
  <g class="layer"><title>Layer 1</title><g id="grp" transform="translate(30 20)">
    <rect id="box" x="0" y="0" width="200" height="100" fill="teal" stroke="black" stroke-width="2"
      transform="translate(100 100) scale(1.5)" clip-path="url(#cp)" filter="url(#box_blur)"/>
  </g></g></svg>`

/** Whether a result of the operation is painted at the point (x, y) of the source rect's own coordinates. */
const paintedAt = (page, x, y) => page.evaluate(([x, y]) => {
  const p = new DOMPoint(x, y).matrixTransform(window.sourceMatrix)
  return Boolean(document.elementFromPoint(p.x, p.y)?.closest('#grp'))
}, [x, y])

const results = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#grp path')).map((p) => ({
  clip: p.getAttribute('clip-path'), filter: p.getAttribute('filter'), id: p.id, width: p.getAttribute('stroke-width')
})))

const OPERATIONS = {
  // the cut line, in drawing coordinates: down through the visible half
  cutter: (c) => c.cutShapes([{ x: 205, y: 60 }, { x: 205, y: 320 }]),
  segment: (c) => c.segmentSelection({ mode: 'grid', axis: 'vertical', count: 3, split: true }),
  offset: (c) => c.offsetPath(-5),
  strokeToPath: (c) => c.strokeToPath()
}

test.describe('Clip, mask and filter survive an operation that rebuilds a shape', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((svg) => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString(svg)
      window.svgEditor.updateCanvas(true)
      window.sourceMatrix = document.getElementById('box').getScreenCTM()
    }, DRAWING)
  })

  for (const [name, operation] of Object.entries(OPERATIONS)) {
    test(`${name} keeps them where they were`, async ({ page }) => {
      expect(await paintedAt(page, 50, 50)).toBe(true)
      expect(await paintedAt(page, 150, 50)).toBe(false)
      // selected only for the operation: the selection's outline would lie over the sampled points
      await page.evaluate(`(c => { c.selectOnly([document.getElementById('box')], true); (${operation})(c) })(window.svgEditor.svgCanvas)`)
      await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())

      expect(await paintedAt(page, 50, 50)).toBe(true)
      expect(await paintedAt(page, 150, 50)).toBe(false)
      if (name === 'strokeToPath') {
        // the rect stays as the fill: the group around it and its outline carries what covers both
        const group = await page.evaluate(() => {
          const g = document.getElementById('box').parentElement
          return { id: g.id, clip: g.getAttribute('clip-path'), filter: g.getAttribute('filter') }
        })
        expect(group).toEqual({ id: group.id, clip: 'url(#cp)', filter: `url(#${group.id}_blur)` })
        return
      }
      const made = await results(page)
      expect(made.length).toBeGreaterThan(0)
      expect(made.map((p) => p.clip)).toEqual(made.map(() => 'url(#cp)'))
      // each result has a filter of its own, found by its own name
      expect(made.map((p) => p.filter)).toEqual(made.map((p) => `url(#${p.id}_blur)`))
      expect(made.map((p) => p.width)).toEqual(made.map(() => '2'))
    })
  }

  test('a turned, mirrored shape keeps its clip in place', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const box = document.getElementById('box')
      box.setAttribute('transform', 'rotate(25 180 190) translate(280 130) scale(-1 1.2)')
      window.sourceMatrix = box.getScreenCTM()
      c.selectOnly([box], true)
      c.segmentSelection({ mode: 'radial', count: 4, split: true })
      c.clearSelection()
    })
    for (const [x, y, shown] of [[30, 20, true], [70, 80, true], [130, 20, false], [180, 80, false]]) {
      expect(await paintedAt(page, x, y), `${x},${y}`).toBe(shown)
    }
  })

  test('a clipped group cut in two clips both halves', async ({ page }) => {
    const clips = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const box = document.getElementById('box')
      box.removeAttribute('clip-path')
      const group = document.getElementById('grp')
      group.setAttribute('clip-path', 'url(#cp)')
      c.selectOnly([group], true)
      c.cutShapes([{ x: 205, y: 0 }, { x: 205, y: 400 }])
      return Array.from(document.querySelectorAll('#svgcontent .layer > g')).map((g) => g.getAttribute('clip-path'))
    })
    expect(clips).toEqual(['url(#cp)', 'url(#cp)'])
  })
})
