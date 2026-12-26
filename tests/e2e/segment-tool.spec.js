import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Segment, radial and not split: each spoke is a divider line from the centre out to where it leaves the shape. On a ring the
// spoke crosses the shape's outline twice (the hole, then the outer edge) and must run to the *far* one (a distance helper once
// read the centre's {cx, cy} as {x, y}, so every crossing tied and the first one won: the spoke stopped at the hole).
test.describe('Segment tool', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <path id="ring" fill="#888" fill-rule="evenodd" d="M150 150 V250 H250 V150 Z M100 100 H300 V300 H100 Z"/>
      </g>
    </svg>`)
  })

  test('a radial divider line on a ring runs out to the outer edge, not just to the hole', async ({ page }) => {
    const lines = await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly([canvas.getElement('ring')])
      canvas.segmentSelection({ mode: 'radial', count: 4, split: false, startAngle: -90 })
      const group = canvas.getSelectedElements()[0]
      return [...group.querySelectorAll('[se\\:segment-line], line')].map((l) => ({
        x1: Number(l.getAttribute('x1')), y1: Number(l.getAttribute('y1')), x2: Number(l.getAttribute('x2')), y2: Number(l.getAttribute('y2'))
      }))
    })
    expect(lines).toHaveLength(4)
    // the spoke pointing up starts at the centre (200, 200) and leaves the ring at the top edge, y = 100 (the hole's edge is y = 150)
    const up = lines.find((l) => Math.abs(l.x2 - 200) < 1 && l.y2 < l.y1)
    expect(up).toBeTruthy()
    expect(up.y2).toBeLessThan(110)
  })
})

// Segment works in the frame of the shape's parent, where its results are written. It used to measure in the drawing's
// frame: under a transformed group (the Segment group itself, once moved) the lines landed twice as far, and switching to
// Split dropped the group, so the shape jumped back to where it was before the move.
test.describe('Segment tool under a transformed group', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  const load = (page, body) => setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
    <g class="layer"><title>Layer 1</title>${body}</g></svg>`)
  const segment = (page, id, params) => page.evaluate(({ id, params }) => {
    const canvas = window.svgEditor.svgCanvas
    if (id) canvas.selectOnly([canvas.getElement(id)])
    canvas.segmentSelection(params)
  }, { id, params })
  /** The boxes, as drawn, of what matches `selector` in the layer (screen pixels, relative to the page's corner). */
  const boxes = (page, selector) => page.evaluate((selector) => {
    const svg = document.querySelector('#svgcontent')
    const toDoc = svg.getScreenCTM().inverse()
    return [...svg.querySelectorAll(selector)].map((el) => {
      const b = el.getBBox()
      const m = toDoc.multiply(el.getScreenCTM())
      const a = new DOMPoint(b.x, b.y).matrixTransform(m)
      const z = new DOMPoint(b.x + b.width, b.y + b.height).matrixTransform(m)
      return [a.x, a.y, z.x, z.y].map(Math.round)
    })
  }, selector)
  const union = (list) => [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...list.map((b) => b[i])))
  const content = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().querySelector('g.layer').innerHTML)

  const rect = '<rect id="r" x="100" y="100" width="90" height="90" fill="#888"/>'
  const lines = { mode: 'grid', count: 2, split: false, axis: 'vertical' }
  const move = (page) => page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements(200, 0))

  test('new divider lines on a moved segment group lie on the shape', async ({ page }) => {
    await load(page, rect)
    await segment(page, 'r', { ...lines, count: 1 })
    await move(page)
    await segment(page, null, lines)
    expect(await boxes(page, 'g.layer line')).toEqual(expect.arrayContaining([[330, 100, 330, 190], [360, 100, 360, 190]]))
  })

  test('splitting a moved segment group keeps the shape where it is, in one undo step', async ({ page }) => {
    await load(page, rect)
    await segment(page, 'r', { ...lines, count: 1 })
    await move(page)
    const before = await content(page)
    await segment(page, null, { ...lines, split: true })
    const pieces = await boxes(page, 'g.layer path')
    expect(pieces).toHaveLength(3)
    expect(union(pieces)).toEqual([300, 100, 390, 190])
    await expect(page.locator('#svgcontent g.layer g')).toHaveCount(0)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await content(page)).toBe(before)
  })

  test('splitting keeps a segment group that has a look of its own', async ({ page }) => {
    await load(page, `<g id="g" xmlns:se="http://svg-edit.googlecode.com" se:segment="grid;count=1;split=0;axis=vertical" opacity="0.5">${rect}<line x1="145" y1="100" x2="145" y2="190" stroke="#000" se:segment-line="1"/></g>`)
    await segment(page, 'g', { ...lines, split: true })
    await expect(page.locator('#svgcontent g#g[opacity="0.5"] > path')).toHaveCount(3)
    await expect(page.locator('#svgcontent line')).toHaveCount(0)
  })

  test('radial pieces of a shape in a transformed group are its quarters', async ({ page }) => {
    await load(page, `<g transform="translate(200 50)">${rect}</g>`)
    await segment(page, 'r', { mode: 'radial', count: 4, split: true, startAngle: -90 })
    expect((await boxes(page, 'g.layer path')).sort()).toEqual([
      [300, 150, 345, 195], [300, 195, 345, 240], [345, 150, 390, 195], [345, 195, 390, 240]
    ])
  })

  test('pieces of a scaled shape keep the stroke it showed', async ({ page }) => {
    await load(page, '<rect id="r" x="50" y="50" width="45" height="45" fill="#888" stroke="#000" stroke-width="3" transform="scale(2)"/>')
    await segment(page, 'r', { ...lines, split: true })
    const widths = await page.evaluate(() => [...document.querySelectorAll('#svgcontent g.layer > path')].map((p) => p.getAttribute('stroke-width')))
    expect(widths).toEqual(['6', '6', '6'])
  })

  test('a split that makes no pieces leaves the segment group as it was', async ({ page }) => {
    await load(page, '<g id="g" xmlns:se="http://svg-edit.googlecode.com" se:segment="grid;count=1;split=0;axis=vertical"><line id="l" x1="100" y1="100" x2="200" y2="100" stroke="#000"/><line x1="150" y1="90" x2="150" y2="110" stroke="#000" se:segment-line="1"/></g>')
    const before = await content(page)
    await segment(page, 'g', { ...lines, split: true })
    expect(await content(page)).toBe(before)
  })
})
