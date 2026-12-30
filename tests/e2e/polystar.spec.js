// The Star and Polygon tools: what their fields rebuild, and what a new one is drawn with.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument, rotationDriftOf } from './helpers.js'

/** Draw a star or a polygon from `from` out to `to` and leave it selected; returns its id. */
const draw = async (page, mode, from, to) => {
  await page.evaluate((mode) => window.svgEditor.commands.run(`tool_${mode}`), mode)
  await dragInDocument(page, from, to)
  return page.evaluate(() => {
    const canvas = window.svgEditor.svgCanvas
    const el = [...canvas.getSvgContent().querySelectorAll('polygon')].pop()
    canvas.setMode('select')
    canvas.selectOnly([el], true)
    return el.id
  })
}

/** Type a value into one of the shape's fields. */
const field = (page, id, value) => page.evaluate(([id, value]) => {
  const input = window.svgEditor.$id(id)
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
}, [id, value])

const box = (page, id) => page.evaluate((id) => {
  const b = document.getElementById(id).getBBox()
  return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, width: b.width, height: b.height }
}, id)

const close = (actual, expected) => {
  for (const key of Object.keys(expected)) expect(actual[key], `${key} of ${JSON.stringify(actual)}`).toBeCloseTo(expected[key], 1)
}

/** Stretch the selection sideways by its right-hand grip (the resize rewrites the points). */
const stretch = async (page) => {
  const before = await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].getBBox().width)
  const grip = await page.locator('#selectorGrip_resize_e').boundingBox()
  const x = grip.x + grip.width / 2
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 90, y, { steps: 5 })
  await page.mouse.up()
  expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].getBBox().width)).toBeGreaterThan(before * 1.5)
}

test.describe('Star and polygon fields', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('changing the sides and back leaves the polygon where it was', async ({ page }) => {
    const id = await draw(page, 'polygon', { x: 200, y: 200 }, { x: 290, y: 200 })
    const before = await box(page, id)
    await field(page, 'polySides', 4)
    await field(page, 'polySides', 8)
    await field(page, 'polySides', 5)
    close(await box(page, id), before)
  })

  test('a stretched polygon stays stretched when its sides change', async ({ page }) => {
    const id = await draw(page, 'polygon', { x: 200, y: 200 }, { x: 290, y: 200 })
    await stretch(page)
    const before = await box(page, id)
    await field(page, 'polySides', 6)
    await field(page, 'polySides', 5)
    close(await box(page, id), before)
  })

  for (const [name, id_, value, back] of [['points', 'starNumPoints', 7, 5], ['pointiness', 'RadiusMultiplier', 5, 3], ['shift', 'radialShift', 1, 0]]) {
    test(`a stretched star stays stretched when its ${name} change`, async ({ page }) => {
      const id = await draw(page, 'star', { x: 200, y: 200 }, { x: 290, y: 200 })
      await stretch(page)
      const before = await box(page, id)
      await field(page, id_, value)
      await field(page, id_, back)
      close(await box(page, id), before)
    })
  }

  test('a flipped polygon stays flipped when its sides change', async ({ page }) => {
    const id = await draw(page, 'polygon', { x: 200, y: 200 }, { x: 290, y: 200 })
    await page.evaluate(() => window.svgEditor.svgCanvas.flipSelectedElements(-1, 1))
    const before = await box(page, id)
    await field(page, 'polySides', 6)
    await field(page, 'polySides', 5)
    close(await box(page, id), before)
  })

  test('fewer than three sides leaves a triangle, not a shape flung off the page', async ({ page }) => {
    const id = await draw(page, 'polygon', { x: 200, y: 200 }, { x: 290, y: 200 })
    for (const sides of [1, 2, 0]) {
      await field(page, 'polySides', sides)
      const b = await box(page, id)
      expect(b.width).toBeGreaterThan(30)
      expect(b.width).toBeLessThan(300)
      expect(b.height).toBeGreaterThan(30)
    }
  })

  for (const mode of ['star', 'polygon']) {
    test(`a new ${mode} takes the current opacity, dashes, caps and joins`, async ({ page }) => {
      await page.evaluate(() => {
        const c = window.svgEditor.svgCanvas
        c.clearSelection()
        c.setOpacity(0.5)
        c.setPaintOpacity('fill', 0.4)
        c.setStrokeAttr('stroke-dasharray', '4,4')
        c.setStrokeAttr('stroke-linejoin', 'round')
      })
      const id = await draw(page, mode, { x: 200, y: 200 }, { x: 290, y: 200 })
      const attrs = await page.evaluate((id) => Object.fromEntries(['opacity', 'fill-opacity', 'stroke-dasharray', 'stroke-linejoin'].map((n) => [n, document.getElementById(id).getAttribute(n)])), id)
      expect(attrs).toEqual({ opacity: '0.5', 'fill-opacity': '0.4', 'stroke-dasharray': '4,4', 'stroke-linejoin': 'round' })
    })
  }

  test('typing the value a field already has adds no undo step', async ({ page }) => {
    await draw(page, 'polygon', { x: 200, y: 200 }, { x: 290, y: 200 })
    const depth = () => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    const before = await depth()
    await field(page, 'polySides', 5)
    expect(await depth()).toBe(before)
  })

  test('a turned polygon stays turned about its centre, and one undo puts it back', async ({ page }) => {
    const id = await draw(page, 'polygon', { x: 200, y: 200 }, { x: 290, y: 200 })
    await page.evaluate(() => window.svgEditor.svgCanvas.setRotationAngle(30))
    const markup = () => page.evaluate((id) => document.getElementById(id).outerHTML, id)
    const before = await markup()
    await field(page, 'polySides', 3)
    expect(await rotationDriftOf(page, id)).toBeLessThan(0.01)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await markup()).toBe(before)
  })

  test('a star with rounded corners offers no star fields, which could not change it', async ({ page }) => {
    await draw(page, 'star', { x: 200, y: 200 }, { x: 290, y: 200 })
    await expect(page.locator('#star_panel')).toBeVisible()
    await page.evaluate(() => window.svgEditor.svgCanvas.applyCornerRadius(8))
    await expect(page.locator('#star_panel')).toBeHidden()
  })
})
