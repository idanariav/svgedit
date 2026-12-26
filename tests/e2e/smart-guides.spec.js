import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Smart guides (ext-smart-guides): the marks every snap draws must sit on top of the drawing and where the snapped thing is,
// also for a drawing loaded after the editor started, a turned path and a shape inside a moved group.

const head = '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>'
const load = (page, body) => page.evaluate((svg) => {
  window.svgEditor.svgCanvas.setSvgString(svg)
  window.svgEditor.updateCanvas()
  window.svgEditor.svgCanvas.clearSelection()
}, `${head}${body}</g></svg>`)

const centre = (page, selector) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}, selector)

const zoomOf = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getZoom())

/** Press at `from` and move to `to`, leaving the button down so the guides stay up. */
const dragHold = async (page, from, to) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8)
}

/** Screen centres of the overlay's marks of one tag. */
const marks = (page, tag) => page.evaluate((t) => Array.from(document.querySelectorAll(`#smartGuides ${t}`), (m) => {
  const r = m.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}), tag)

const enter = (page, group, child) => page.evaluate(([g, c]) => {
  const canvas = window.svgEditor.svgCanvas
  canvas.setContext(document.getElementById(g))
  canvas.selectOnly([document.getElementById(c)], true)
  document.getElementById(c).scrollIntoView({ block: 'center', inline: 'center' })
}, [group, child])

test.describe('smart guides', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
  })

  test('the guides stay above a drawing loaded after the editor started', async ({ page }) => {
    await load(page, '<rect id="a" x="100" y="100" width="100" height="50" fill="red"/>')
    const above = await page.evaluate(() => {
      const content = document.querySelector('#svgcontent')
      return Boolean(content.compareDocumentPosition(document.querySelector('#smartGuides')) & Node.DOCUMENT_POSITION_FOLLOWING)
    })
    expect(above).toBe(true)
    // the ruler guides share #svgroot with them, and hid behind the drawing the same way
    expect(await page.evaluate(() => Boolean(document.querySelector('#svgcontent').compareDocumentPosition(document.querySelector('#rulerGuides')) &
      Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
  })

  test('a node of a turned path lines up where it is on screen, and the guide is drawn there', async ({ page }) => {
    await load(page, '<path id="p" d="M100,100 L300,100 L300,200" transform="rotate(30 200 150)" fill="none" stroke="black"/>')
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.pathActions.toEditMode(document.getElementById('p'))
    })
    const first = await centre(page, '#pathpointgrip_0')
    const last = await centre(page, '#pathpointgrip_2')
    const zoom = await zoomOf(page)
    // drag the last node to 3 px beside the first one's screen column, with Shift: it lands in that column
    await page.mouse.move(last.x, last.y)
    await page.mouse.down()
    await page.keyboard.down('Shift') // after the press: with it down the press would add to the node selection
    for (let i = 1; i <= 8; i++) await page.mouse.move(last.x + (first.x + 3 * zoom - last.x) * i / 8, last.y + 20 * i / 8)
    const moved = await centre(page, '#pathpointgrip_2')
    const rings = await marks(page, 'circle')
    await page.mouse.up()
    await page.keyboard.up('Shift')
    expect(Math.abs(moved.x - first.x)).toBeLessThan(1.5)
    expect(rings).toHaveLength(1)
    expect(Math.hypot(rings[0].x - first.x, rings[0].y - first.y)).toBeLessThan(1.5)
  })

  test('a west resize inside a moved group lands on the other object', async ({ page }) => {
    await load(page, '<rect id="ref" x="100" y="300" width="50" height="50" fill="blue"/>' +
      '<g id="grp" transform="translate(200 0)"><rect id="a" x="0" y="100" width="100" height="50" fill="red" stroke="none"/></g>')
    await enter(page, 'grp', 'a')
    const grip = await centre(page, '#selectorGrip_resize_w')
    const zoom = await zoomOf(page)
    // the left edge is at 200; ask for 154, four short of the reference's right edge at 150
    await dragHold(page, grip, { x: grip.x - 46 * zoom, y: grip.y })
    await page.mouse.up()
    const left = await page.evaluate(() => Number(document.getElementById('a').getAttribute('x')) + 200)
    expect(left).toBeCloseTo(150, 0)
  })

  test('the angle label of a turn inside a moved group is drawn over the shape', async ({ page }) => {
    await load(page, '<g id="grp" transform="translate(200 120)"><rect id="a" x="0" y="0" width="100" height="100" fill="red"/></g>')
    await enter(page, 'grp', 'a')
    const grip = await centre(page, '#selectorGrip_rotate')
    const mid = await centre(page, '#a')
    const radius = mid.y - grip.y
    // to 44 degrees: within reach of 45
    const rad = 44 * Math.PI / 180
    await dragHold(page, grip, { x: mid.x + radius * Math.sin(rad), y: mid.y - radius * Math.cos(rad) })
    const labels = await marks(page, 'text')
    await page.mouse.up()
    expect(labels).toHaveLength(1)
    expect(Math.abs(labels[0].x - mid.x)).toBeLessThan(3)
    expect(Math.abs(labels[0].y - mid.y)).toBeLessThan(30)
  })

  test('a turn inside a moved group follows the pointer about the shape', async ({ page }) => {
    await load(page, '<g id="grp" transform="translate(200 120)"><rect id="a" x="0" y="0" width="100" height="100" fill="red"/></g>')
    await enter(page, 'grp', 'a')
    const grip = await centre(page, '#selectorGrip_rotate')
    const mid = await centre(page, '#a')
    await dragHold(page, grip, { x: mid.x + (mid.y - grip.y), y: mid.y })
    await page.mouse.up()
    const angle = await page.evaluate(() => window.svgEditor.svgCanvas.getRotationAngle(document.getElementById('a')))
    expect(angle).toBeCloseTo(90, 0)
  })

  test('several objects inside a moved group turn about their middle, following the pointer', async ({ page }) => {
    await load(page, '<g id="grp" transform="translate(200 120)"><rect id="a" x="0" y="0" width="40" height="40"/>' +
      '<rect id="b" x="60" y="60" width="40" height="40"/></g>')
    await enter(page, 'grp', 'a')
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('a'), document.getElementById('b')], true))
    const a = await centre(page, '#a')
    const b = await centre(page, '#b')
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    // the handle is pressed where it is and taken a quarter turn about the middle of the two
    const grip = await centre(page, '#selectorGrip_rotate')
    const to = { x: mid.x - (grip.y - mid.y), y: mid.y + (grip.x - mid.x) }
    await dragHold(page, grip, to)
    await page.mouse.up()
    const after = await centre(page, '#a')
    expect(Math.hypot(after.x - (mid.x - (a.y - mid.y)), after.y - (mid.y + (a.x - mid.x)))).toBeLessThan(2)
  })

  test('a resize inside a scaled and moved group lands the stroked edge on the other object', async ({ page }) => {
    await load(page, '<rect id="ref" x="500" y="300" width="50" height="50" fill="blue"/>' +
      '<g id="grp" transform="translate(100 20) scale(2)"><rect id="a" x="0" y="50" width="100" height="50" fill="red" stroke="black" stroke-width="4"/></g>')
    await enter(page, 'grp', 'a')
    const grip = await centre(page, '#selectorGrip_resize_e')
    const zoom = await zoomOf(page)
    // the painted right edge is at 100 + 2 * (100 + 2) = 304; the drag asks for about 496, short of the reference's left edge
    // at 500
    await dragHold(page, grip, { x: grip.x + 192 * zoom, y: grip.y })
    await page.mouse.up()
    const painted = await page.evaluate(() => 100 + 2 * (Number(document.getElementById('a').getAttribute('width')) + 2))
    expect(painted).toBeCloseTo(500, 0)
  })
})

test.describe('editing inside a transformed group', () => {
  const enter = async (page, transform) => {
    await visitAndApproveStorage(page)
    await page.evaluate((t) => {
      window.svgEditor.setConfig({ gridSnapping: false })
      const c = window.svgEditor.svgCanvas
      c.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><g class="layer"><title>Layer 1</title><g id="grp" transform="${t}"><rect id="a" x="20" y="20" width="60" height="40" fill="#f00"/><rect id="b" x="100" y="80" width="40" height="30" fill="#00f"/></g></g></svg>`)
      window.svgEditor.updateCanvas()
      c.getCurConfig().smartSnapping = false
      c.setContext(document.getElementById('grp'))
    }, transform)
  }
  const box = (page, id) => page.evaluate((i) => {
    const r = document.getElementById(i).getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  }, id)
  const dragGrip = async (page, dir, dx, dy) => {
    const g = await page.locator(`#selectorGrip_resize_${dir}`).boundingBox()
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
    await page.mouse.down()
    await page.mouse.move(g.x + g.width / 2 + dx, g.y + g.height / 2 + dy, { steps: 6 })
    await page.mouse.up()
  }

  for (const [what, transform, dir, dx, dy] of [
    ['scaled', 'scale(2)', 'e', 60, 0],
    ['turned a quarter', 'translate(400,0) rotate(90)', 's', 0, 60]
  ]) {
    test(`a resize in a ${what} group moves the edge as far as the pointer`, async ({ page }) => {
      await enter(page, transform)
      await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('a')], true))
      const before = await box(page, 'a')
      await dragGrip(page, what === 'scaled' ? dir : 'e', dx, dy)
      const after = await box(page, 'a')
      expect(after.w - before.w).toBeCloseTo(dx, -1)
      expect(after.h - before.h).toBeCloseTo(dy, -1)
    })
  }

  test('the box of several shapes selected in a moved group is drawn around them', async ({ page }) => {
    await enter(page, 'translate(150,90)')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('a'), document.getElementById('b')], true)
    })
    const [a, b, frame] = [await box(page, 'a'), await box(page, 'b'), await box(page, 'groupSelectedBox')]
    expect(Math.abs(frame.x - a.x)).toBeLessThan(2)
    expect(Math.abs(frame.y - a.y)).toBeLessThan(2)
    expect(Math.abs(frame.x + frame.w - (b.x + b.w))).toBeLessThan(2)
  })

  test('a Shift turn inside a turned group lands on the angle seen', async ({ page }) => {
    await enter(page, 'translate(200,40) rotate(10)')
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('a')], true))
    const grip = await page.locator('#selectorGrip_rotate').boundingBox()
    const r = await box(page, 'a')
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.keyboard.down('Shift')
    await page.mouse.move(r.x + r.w / 2 + 80, r.y + r.h / 2 - 50, { steps: 8 })
    await page.mouse.up()
    await page.keyboard.up('Shift')
    const own = await page.evaluate(() => window.svgEditor.svgCanvas.getRotationAngle(document.getElementById('a')))
    expect(own).not.toBe(0)
    expect(Math.abs((own + 10) % 15)).toBeLessThan(0.1)
  })
})
