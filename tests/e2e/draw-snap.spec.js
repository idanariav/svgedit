import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Drawing tools snap the points they place to other objects (anchors, box corners / midpoints /
// centres / edge lines) and to the page, with grid snapping off; the pencil stays free-hand.
test.describe('Snapping while drawing', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <rect id="ref" x="200" y="200" width="100" height="100" fill="#cccccc"/>
        <polygon id="tri" points="450,100 500,180 400,180" fill="#cccccc"/>
      </g>
    </svg>`)
  })

  const tool = (page, id) => page.evaluate((i) => window.svgEditor.commands.run(i), id)
  const drag = (page, from, to, mods) => page.evaluate(([a, b, m]) => window.svgEditor.automation.pointer([{ kind: 'drag', ...a, to: b, mods: m }]), [from, to, mods])
  const last = (page, selector) => page.locator(`#svgcontent g.layer > ${selector}`).last()
  const num = async (loc, attr) => Number(await loc.getAttribute(attr))
  const guideCount = (page) => page.evaluate(() => document.querySelector('#smartGuides')?.childElementCount ?? 0)

  test('a rectangle starts 3px off another one\'s corner and lands on it', async ({ page }) => {
    await tool(page, 'tool_rect')
    await drag(page, { x: 197, y: 198 }, { x: 410, y: 420 })
    const rect = page.locator('#svgcontent g.layer > rect:not(#ref)')
    await expect(rect).toHaveCount(1)
    expect(await num(rect, 'x')).toBe(200)
    expect(await num(rect, 'y')).toBe(200)
  })

  test('the dragged corner snaps too, to an edge line when no point is near', async ({ page }) => {
    await tool(page, 'tool_rect')
    // x 60 -> 305 is 5 off the reference's right edge (300); y 20 -> 410 has nothing near it
    await drag(page, { x: 60, y: 20 }, { x: 305, y: 410 })
    const rect = page.locator('#svgcontent g.layer > rect:not(#ref)')
    expect(await num(rect, 'x') + await num(rect, 'width')).toBe(300)
    expect(await num(rect, 'y') + await num(rect, 'height')).toBe(410)
  })

  test('the guides disappear when the button is released', async ({ page }) => {
    await tool(page, 'tool_rect')
    await page.evaluate(() => window.svgEditor.automation.pointer([
      { kind: 'down', x: 197, y: 198 },
      { kind: 'move', x: 250, y: 260 }
    ]))
    expect(await guideCount(page)).toBeGreaterThan(0)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'up', x: 250, y: 260 }]))
    expect(await guideCount(page)).toBe(0)
  })

  test('a line snaps both ends, to the page corner and to an anchor of a polygon', async ({ page }) => {
    await tool(page, 'tool_line')
    // Alt keeps the end free of ext-connector's binding to the shape's edge.
    await drag(page, { x: 3, y: 2 }, { x: 452, y: 98 }, { alt: true })
    const line = page.locator('#svgcontent g.layer > line')
    expect([await num(line, 'x1'), await num(line, 'y1')]).toEqual([0, 0])
    expect([await num(line, 'x2'), await num(line, 'y2')]).toEqual([450, 100])
  })

  test('the pen places its anchors on other objects\' anchors', async ({ page }) => {
    await tool(page, 'tool_path')
    await page.evaluate(() => window.svgEditor.automation.pointer([
      { kind: 'click', x: 100, y: 400 },
      { kind: 'click', x: 203, y: 297 },
      { kind: 'dblclick', x: 500, y: 400 }
    ]))
    const d = await page.locator('#svgcontent g.layer > path').last().getAttribute('d')
    const nums = d.match(/-?\d+(\.\d+)?/g).map(Number)
    // M 100 400, a point snapped to the reference's bottom-left corner (200, 300), then the last one
    expect(nums.slice(0, 4)).toEqual([100, 400, 200, 300])
  })

  test('the pen\'s next anchor snaps to a construction angle from the previous one', async ({ page }) => {
    await tool(page, 'tool_path')
    await page.evaluate(() => window.svgEditor.automation.pointer([
      { kind: 'click', x: 100, y: 400 },
      { kind: 'click', x: 350, y: 153 },
      { kind: 'dblclick', x: 560, y: 420 }
    ]))
    const d = await page.locator('#svgcontent g.layer > path').last().getAttribute('d')
    const nums = d.match(/-?\d+(\.\d+)?/g).map(Number)
    // M 100 400, then an anchor 247 up and 250 across is pulled onto the 45 degree ray from it
    expect(Math.abs(nums[2] - nums[0])).toBeCloseTo(Math.abs(nums[3] - nums[1]), 1)
  })

  test('the curvature tool\'s anchors land on other objects\' anchors, and its preview does not snap to itself', async ({ page }) => {
    await tool(page, 'tool_curvature')
    await page.evaluate(() => window.svgEditor.automation.pointer([
      { kind: 'click', x: 100, y: 400 },
      { kind: 'click', x: 203, y: 297 },
      { kind: 'dblclick', x: 500, y: 420 }
    ]))
    const d = await page.locator('#svgcontent g.layer > path').last().getAttribute('d')
    expect(d).toMatch(/^M\s*100[ ,]+400/)
    expect(d).toMatch(/\b200[ ,]+300\b/) // the second anchor, snapped to the reference's bottom-left corner
  })

  test('the cutter\'s first vertex and its rubber band snap', async ({ page }) => {
    await tool(page, 'tool_cutter')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'down', x: 197, y: 198 }]))
    const start = await page.evaluate(() => document.querySelector('#cutter_preview_line')?.getAttribute('d'))
    expect(start).toMatch(/200[ ,]+200/)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'up', x: 197, y: 198 }, { kind: 'move', x: 303, y: 302 }]))
    const band = await page.evaluate(() => document.querySelector('#cutter_preview_line')?.getAttribute('d'))
    expect(band).toMatch(/300[ ,]+300/)
    await tool(page, 'tool_select') // leaving the tool tears the half-made cut down
  })

  test('a star\'s centre snaps (polystar tool)', async ({ page }) => {
    await tool(page, 'tool_polygon')
    await drag(page, { x: 252, y: 247 }, { x: 330, y: 330 })
    const poly = page.locator('#svgcontent g.layer > polygon:not(#tri)')
    await expect(poly).toHaveCount(1)
    expect(await num(poly, 'cx')).toBe(250)
    expect(await num(poly, 'cy')).toBe(250)
  })

  test('an arc from the shape family starts on the corner it was pressed next to', async ({ page }) => {
    await tool(page, 'tool_arc')
    await drag(page, { x: 197, y: 198 }, { x: 100, y: 100 })
    const d = await last(page, 'path').getAttribute('d')
    expect(d).toMatch(/^M\s*200\s*,\s*200\b/)
    expect(d).toMatch(/\b100\s*,\s*100\s*$/) // the far end had nothing near it
  })

  test('the pencil is free-hand: no snapping and no guides while it draws near other objects', async ({ page }) => {
    await tool(page, 'tool_fhpath')
    const stroke = Array.from({ length: 40 }, (_, i) => ({ x: 197 - i * 2, y: 198 + i * 3 }))
    await page.evaluate((pts) => window.svgEditor.automation.pointer([
      { kind: 'down', ...pts[0] },
      ...pts.slice(1, -1).map((p) => ({ kind: 'move', ...p })),
      { kind: 'up', ...pts[pts.length - 1] }
    ]), stroke)
    expect(await guideCount(page)).toBe(0)
    const d = await last(page, 'path').getAttribute('d')
    expect(d).toMatch(/M\s*19[5-9]/) // starts where the pen went down, not on the corner (200, 200)
  })

  test('the Smart snapping switch turns it off', async ({ page }) => {
    await page.evaluate(() => { window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false })
    await tool(page, 'tool_rect')
    await drag(page, { x: 197, y: 198 }, { x: 410, y: 420 })
    const rect = page.locator('#svgcontent g.layer > rect:not(#ref)')
    expect(await num(rect, 'x')).toBe(197)
    expect(await num(rect, 'y')).toBe(198)
  })

  test('grid snapping wins when it is on', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: true, snappingStep: 10 }))
    await tool(page, 'tool_rect')
    await drag(page, { x: 197, y: 198 }, { x: 410, y: 420 })
    const rect = page.locator('#svgcontent g.layer > rect:not(#ref)')
    expect(await num(rect, 'x')).toBe(200)
    expect(await num(rect, 'y')).toBe(200)
  })
  test('the grid settings\' Snap to grid takes effect at once, without a reload', async ({ page }) => {
    await page.evaluate(() => {
      const settings = document.querySelector('#grid_settings')
      settings.$step.value = '10'
      settings.$step.dispatchEvent(new Event('change'))
      settings.$snap.checked = true
      settings.$snap.dispatchEvent(new Event('change'))
    })
    await tool(page, 'tool_rect')
    // far from #ref and #tri: only the grid can move these points
    await drag(page, { x: 43, y: 57 }, { x: 128, y: 134 })
    const rect = last(page, 'rect:not(#ref)')
    expect([await num(rect, 'x'), await num(rect, 'y'), await num(rect, 'width'), await num(rect, 'height')]).toEqual([40, 60, 90, 70])
  })

  test.describe('hovering before the press', () => {
    const hover = (page, x, y) => page.evaluate(([px, py]) => window.svgEditor.automation.pointer([{ kind: 'move', x: px, y: py }]), [x, y])

    test('shows where a press would land, and nothing else changes', async ({ page }) => {
      await tool(page, 'tool_rect')
      expect(await guideCount(page)).toBe(0)
      await hover(page, 197, 198) // 3px off the reference's corner
      expect(await guideCount(page)).toBeGreaterThan(0)
      await hover(page, 60, 20) // nothing near
      expect(await guideCount(page)).toBe(0)
      await expect(page.locator('#svgcontent g.layer > *')).toHaveCount(3) // title, ref, tri: nothing was drawn
    })

    test('a tool that opted in with snap: true hovers too; select and the pencil do not', async ({ page }) => {
      await tool(page, 'tool_polygon')
      await hover(page, 252, 247)
      expect(await guideCount(page)).toBeGreaterThan(0)
      await tool(page, 'tool_fhpath')
      await hover(page, 197, 198)
      expect(await guideCount(page)).toBe(0)
      await tool(page, 'tool_select')
      await hover(page, 197, 198)
      expect(await guideCount(page)).toBe(0)
    })

    test('leaving the snapping modes or the canvas takes the guide away', async ({ page }) => {
      await tool(page, 'tool_rect')
      await hover(page, 197, 198)
      expect(await guideCount(page)).toBeGreaterThan(0)
      await page.evaluate(() => window.svgEditor.svgCanvas.mouseOutEvent())
      expect(await guideCount(page)).toBe(0)
    })

    test('follows the drawing: a shape drawn after a hover is a target for the next one', async ({ page }) => {
      await tool(page, 'tool_rect')
      await hover(page, 60, 20)
      await drag(page, { x: 20, y: 20 }, { x: 120, y: 80 })
      await tool(page, 'tool_rect')
      await hover(page, 122, 82) // 2px off the new rectangle's far corner
      expect(await guideCount(page)).toBeGreaterThan(0)
    })
  })
})
