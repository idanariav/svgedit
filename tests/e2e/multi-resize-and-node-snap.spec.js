import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A multi-selection resizes each axis on its own (Shift keeps the proportions), and Shift while dragging a path anchor
// snaps it to the alignment lines of the path's other nodes.

const head = '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>'
const load = (page, body) => page.evaluate((svg) => {
  window.svgEditor.svgCanvas.setSvgString(svg)
  window.svgEditor.svgCanvas.clearSelection()
}, `${head}${body}</g></svg>`)

/** Drag with real mouse events, holding Shift for the moves when asked. */
const drag = async (page, from, to, shift = false) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  if (shift) await page.keyboard.down('Shift')
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (to.x - from.x) * i / 8, from.y + (to.y - from.y) * i / 8)
  await page.mouse.up()
  if (shift) await page.keyboard.up('Shift')
}

const gripCentre = (page, dir) => page.evaluate((d) => {
  const r = document.querySelector(`#selectorGrip_resize_${d}`).getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}, dir)

/** Union box of the elements in document units. */
const union = (page, ids) => page.evaluate((list) => {
  const b = window.svgEditor.svgCanvas.getStrokedBBoxDefaultVisible(list.map((id) => document.getElementById(id)))
  return { width: Math.round(b.width), height: Math.round(b.height) }
}, ids)

test.describe('multi-selection resize', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
    await load(page, '<rect id="a" x="100" y="100" width="100" height="50" fill="red"/>' +
      '<rect id="b" x="250" y="100" width="50" height="100" fill="blue"/>')
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly(['a', 'b'].map((id) => document.getElementById(id)), true))
  })

  test('a side grip changes only that side', async ({ page }) => {
    const before = await union(page, ['a', 'b'])
    const zoom = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
    const g = await gripCentre(page, 'e')
    await drag(page, g, { x: g.x + 100 * zoom, y: g.y })
    const after = await union(page, ['a', 'b'])
    expect(after.width).toBeGreaterThan(before.width + 80)
    expect(after.height).toBe(before.height)
  })

  test('a corner grip follows each axis, and Shift keeps the proportions', async ({ page }) => {
    const before = await union(page, ['a', 'b'])
    const zoom = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
    let g = await gripCentre(page, 'se')
    await drag(page, g, { x: g.x + 100 * zoom, y: g.y })
    const free = await union(page, ['a', 'b'])
    expect(free.width).toBeGreaterThan(before.width + 80)
    expect(free.height).toBe(before.height)
    g = await gripCentre(page, 'se')
    await drag(page, g, { x: g.x + 100 * zoom, y: g.y }, true)
    const kept = await union(page, ['a', 'b'])
    expect(kept.width / kept.height).toBeCloseTo(free.width / free.height, 1)
  })
})

// A shape with an effect, rounded corners or a tapered stroke has no size the model can state: its preview was skipped, so it
// stayed as it was while the rest of the selection scaled.
test.describe('multi-selection resize of shapes with feature data', () => {
  const shapes = {
    'a live effect': ['<rect id="a" x="100" y="100" width="100" height="50" fill="red"/>',
      (c) => c.applyLiveEffects([{ name: 'perspective', params: { topLeftX: 0.4 } }]), 'se:fx-d'],
    'rounded corners': ['<rect id="a" x="100" y="100" width="100" height="50" fill="red"/>',
      (c) => c.applyCornerRadius(10), 'se:orig-d'],
    'a tapered stroke': ['<path id="a" d="M100 100 L200 150" fill="none" stroke="#000" stroke-width="8"/>',
      (c) => c.applyTaperStroke({ start: 100, end: 20 }), 'se:taper-d']
  }
  for (const [name, [markup, apply, attr]] of Object.entries(shapes)) {
    test(`${name} scales with the selection, as previewed, in one undo step`, async ({ page }) => {
      await visitAndApproveStorage(page)
      await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
      await load(page, `${markup}<rect id="b" x="250" y="100" width="50" height="100" fill="blue"/>`)
      await page.evaluate(`(() => {
        const c = window.svgEditor.svgCanvas
        c.selectOnly([document.getElementById('a')], true)
        ;(${apply})(c)
        c.clearSelection()
        c.selectOnly(['a', 'b'].map((id) => document.getElementById(id)), true)
      })()`)
      // the drawn width of the shape itself
      const width = () => page.evaluate(() => {
        const el = document.getElementById('a')
        const m = el.parentNode.getScreenCTM().inverse().multiply(el.getScreenCTM())
        const length = el.getTotalLength()
        const xs = []
        for (let at = 0; at <= length; at += 0.5) xs.push(el.getPointAtLength(at).matrixTransform(m).x)
        return Math.max(...xs) - Math.min(...xs)
      })
      const before = await width()
      const source = await page.evaluate((a) => document.getElementById('a').getAttribute(a), attr)
      const zoom = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
      const g = await gripCentre(page, 'e')
      await page.mouse.move(g.x, g.y)
      await page.mouse.down()
      await page.mouse.move(g.x + 200 * zoom, g.y, { steps: 8 })
      const during = await width()
      expect(during / before).toBeCloseTo(2, 0)
      await page.mouse.up()
      // baked, with its source (a tapered stroke is drawn again at its own width, so its ends differ by a few units)
      expect(Math.abs(await width() - during)).toBeLessThan(8)
      expect(await page.evaluate(() => document.getElementById('a').getAttribute('transform'))).toBeNull()
      expect(await page.evaluate((a) => document.getElementById('a').getAttribute(a), attr)).not.toBe(source)
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect(await width()).toBeCloseTo(before, 1)
      expect(await page.evaluate((a) => document.getElementById('a').getAttribute(a), attr)).toBe(source)
    })
  }

  // A release that bakes such a shape once replayed the preview of the last move drag: the resize was undone, and the shape
  // dragged before it moved once more.
  test('a resize after a move drag resizes the selection and leaves the moved shape alone', async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false, smartSnapping: false }))
    await load(page, '<rect id="a" x="100" y="100" width="100" height="50" fill="red"/>' +
      '<rect id="b" x="250" y="100" width="50" height="100" fill="blue"/><rect id="mover" x="100" y="300" width="40" height="40"/>')
    // the move presses on the shape itself, so the page has to be in view
    await page.evaluate(() => window.svgEditor.updateCanvas(true))
    const at = (id) => page.evaluate((i) => document.getElementById(i).getBoundingClientRect().toJSON(), id)
    const start = await at('mover')
    await drag(page, { x: start.x + 10, y: start.y + 10 }, { x: start.x + 70, y: start.y + 50 })
    const moved = await at('mover')
    expect(moved.x).toBeGreaterThan(start.x + 50)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('a')], true)
      c.applyCornerRadius(10)
      c.clearSelection()
      c.selectOnly(['a', 'b'].map((id) => document.getElementById(id)), true)
    })
    const before = await union(page, ['a', 'b'])
    const g = await gripCentre(page, 'se')
    await drag(page, g, { x: g.x + 100, y: g.y + 60 })
    const after = await union(page, ['a', 'b'])
    expect(after.width).toBeGreaterThan(before.width + 50)
    expect(after.height).toBeGreaterThan(before.height + 30)
    expect(await at('mover')).toEqual(moved)
  })

  test('a turned shape with rounded corners is left as the preview showed it', async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
    await load(page, '<rect id="a" x="100" y="100" width="100" height="80" fill="red"/><rect id="b" x="250" y="100" width="50" height="100" fill="blue"/>')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('a')], true)
      c.applyCornerRadius(15)
      c.setRotationAngle(30)
      c.clearSelection()
      c.selectOnly(['a', 'b'].map((id) => document.getElementById(id)), true)
    })
    const drawn = () => page.evaluate(() => {
      const el = document.getElementById('a')
      const m = el.parentNode.getScreenCTM().inverse().multiply(el.getScreenCTM())
      const length = el.getTotalLength()
      const pts = []
      for (let at = 0; at <= length; at += 0.5) pts.push(el.getPointAtLength(at).matrixTransform(m))
      return [Math.min, Math.max].flatMap((f) => [f(...pts.map((p) => p.x)), f(...pts.map((p) => p.y))].map(Math.round))
    })
    const zoom = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
    const g = await gripCentre(page, 'e')
    await page.mouse.move(g.x, g.y)
    await page.mouse.down()
    await page.mouse.move(g.x + 200 * zoom, g.y, { steps: 8 })
    const during = await drawn()
    await page.mouse.up()
    expect(await drawn()).toEqual(during)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.reconcileLiveStack(document.getElementById('a')) !== false &&
      document.getElementById('a').hasAttribute('se:orig-d'))).toBe(true)
  })
})

test.describe('path node Shift-snap', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false, smartSnapping: false }))
    await load(page, '<path id="p" d="M100 100 L300 100 L300 300 L105 290" fill="none" stroke="#000" stroke-width="2"/>')
    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      const path = document.getElementById('p')
      canv.selectOnly([path], true)
      canv.pathActions.toEditMode(path)
    })
  })

  /** The last node of the path, from its `d`. */
  const lastNode = (page) => page.evaluate(() => {
    const nums = document.getElementById('p').getAttribute('d').match(/-?[\d.]+/g).map(Number)
    return { x: Math.round(nums.at(-2) * 10) / 10, y: Math.round(nums.at(-1) * 10) / 10 }
  })

  /** Drag the last node's grip by (dx, dy) document units. */
  const dragNode = async (page, dx, dy, shift) => {
    const box = await page.locator('#pathpointgrip_3').boundingBox()
    const zoom = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await drag(page, from, { x: from.x + dx * zoom, y: from.y + dy * zoom }, shift)
  }

  test('without Shift the node follows the pointer', async ({ page }) => {
    await dragNode(page, -2, 6, false)
    expect(await lastNode(page)).toEqual({ x: 103, y: 296 })
  })

  test('with Shift it snaps onto the x of the first node and the y of the third', async ({ page }) => {
    await dragNode(page, -2, 6, true)
    expect(await lastNode(page)).toEqual({ x: 100, y: 300 })
  })
})
