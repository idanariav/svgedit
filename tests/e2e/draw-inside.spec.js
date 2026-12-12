import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Draw Inside (core/draw-inside.ts) and grayscale (fx-filter.ts's grayscale slice, the Grayscale Preview view toggle).
// Draw Inside: the command wraps one shape so what is drawn next lands inside it, clipped, under its outline; the mode is the
// art group being the editing context, so Escape (from Select) or a press outside ends it, and an empty visit leaves no trace.

/** In the page: a stroked base shape, selected. */
const base = () => {
  const c = window.svgEditor.svgCanvas
  const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'base', x: 40, y: 40, width: 200, height: 160, fill: '#ffcc00', stroke: '#000000', 'stroke-width': 12 } })
  c.undoMgr.snapshots.baseline()
  c.selectOnly([el], true)
}

/** In the page: the RGBA at (x, y) of the drawing rendered through an `<img>` (as the PNG export and any viewer draw it). */
const pixelsAt = async (points) => {
  const svg = window.svgEditor.svgCanvas.getSvgString()
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
}

const state = () => {
  const c = window.svgEditor.svgCanvas
  return {
    active: c.drawInside.active()?.id ?? null,
    mode: c.getMode(),
    steps: c.undoMgr.getUndoStackSize(),
    redo: c.undoMgr.getRedoStackSize(),
    parent: document.getElementById('base').parentElement.getAttribute('se:draw-inside'),
    pressed: document.getElementById('draw_inside').hasAttribute('pressed')
  }
}

test.describe('Draw Inside', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('Shift+D on a shape: a drawn rect lands inside, clipped to it, under its outline; Escape twice ends it', async ({ page }) => {
    await page.evaluate(base)
    const before = await page.evaluate(state)
    await page.keyboard.press('Shift+D')
    const inside = await page.evaluate(state)
    expect(inside.active).toBe('base')
    expect(inside.pressed).toBe(true)
    expect(inside.steps).toBe(before.steps + 1)
    await page.evaluate(async () => {
      window.svgEditor.commands.run('tool_rect')
      // from inside the base to well past its right edge
      await window.svgEditor.automation.pointer([{ kind: 'drag', x: 140, y: 60, to: { x: 400, y: 300 } }])
    })
    const drawn = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const art = c.getCurrentGroup()
      return { art: art?.getAttribute('se:draw-inside-art'), kids: art?.children.length, tag: art?.firstElementChild?.tagName, active: !!c.drawInside.active() }
    })
    expect(drawn).toEqual({ art: '1', kids: 1, tag: 'rect', active: true })
    // the new rect paints over the yellow base (in the editor's current style), and the base's black outline over the rect
    const [inArt, onOutline] = await page.evaluate(pixelsAt, [[200, 150], [240, 150]])
    expect(inArt).not.toEqual([255, 204, 0, 255])
    expect(onOutline).toEqual([0, 0, 0, 255])
    await page.keyboard.press('Escape') // the rect tool → Select
    expect((await page.evaluate(state)).active).toBe('base')
    await page.keyboard.press('Escape') // Select → out of Draw Inside
    const out = await page.evaluate(state)
    expect(out.active).toBe(null)
    expect(out.pressed).toBe(false)
    expect(out.parent).toBe('1')
  })

  test('the clip keeps the art out of the base: past its edge the art does not paint', async ({ page }) => {
    await page.evaluate(base)
    await page.keyboard.press('Shift+D')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', curStyles: false, attr: { id: 'shade', x: 140, y: 0, width: 300, height: 300, fill: '#0000ff', stroke: 'none' } })
    })
    const [inside, outside] = await page.evaluate(pixelsAt, [[200, 150], [300, 150]])
    expect(inside).toEqual([0, 0, 255, 255])
    expect(outside[3]).toBe(0) // nothing there
  })

  test('leaving without drawing takes the wrapping back: no step, nothing to redo, the shape selected again', async ({ page }) => {
    await page.evaluate(base)
    const before = await page.evaluate(state)
    await page.evaluate(() => window.svgEditor.commands.run('draw_inside'))
    await page.evaluate(() => window.svgEditor.commands.run('draw_inside')) // the command again stops
    await page.waitForTimeout(50)
    const after = await page.evaluate(state)
    expect(after.active).toBe(null)
    expect(after.steps).toBe(before.steps)
    expect(after.redo).toBe(0)
    expect(after.parent).toBe(null)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id))).toEqual(['base'])
  })

  test('editing the base drags its outline and clip along, in the same undo step', async ({ page }) => {
    await page.evaluate(base)
    await page.keyboard.press('Shift+D')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', curStyles: false, attr: { id: 'shade', x: 0, y: 0, width: 600, height: 400, fill: '#0000ff', stroke: 'none' } })
      c.leaveContext()
    })
    await page.waitForTimeout(50)
    const steps = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.undoMgr.snapshots.baseline()
      const n = c.undoMgr.getUndoStackSize()
      c.selectOnly([document.getElementById('base')], true)
      c.changeSelectedAttribute('width', 300)
      return { before: n, after: c.undoMgr.getUndoStackSize() }
    })
    expect(steps.after).toBe(steps.before + 1)
    // the art now shows to x = 340; the outline is at the new right edge
    const [widened, edge] = await page.evaluate(pixelsAt, [[300, 150], [340, 150]])
    expect(widened).toEqual([0, 0, 255, 255])
    expect(edge).toEqual([0, 0, 0, 255])
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    const [back] = await page.evaluate(pixelsAt, [[300, 150]])
    expect(back[3]).toBe(0)
  })
})

test.describe('Grayscale', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('the Grayscale amount greys the selection in one undo step; it is saved', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'red', x: 20, y: 20, width: 100, height: 100, fill: '#ff0000', stroke: 'none' } })
      c.undoMgr.snapshots.baseline()
      c.selectOnly([el], true)
    })
    const before = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await page.evaluate(() => {
      const f = document.getElementById('glow_grayscale_amount')
      f.value = '100'
      f.dispatchEvent(new Event('change'))
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(before + 1)
    const [px] = await page.evaluate(pixelsAt, [[70, 70]])
    // sRGB luminance of pure red: 0.2126 × 255 ≈ 54, the same in every channel
    expect(px[0]).toBe(px[1])
    expect(px[1]).toBe(px[2])
    expect(Math.abs(px[0] - 54)).toBeLessThan(3)
  })

  test('Grayscale Preview greys the canvas only: a view state, never saved', async ({ page }) => {
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'red', x: 20, y: 20, width: 100, height: 100, fill: '#ff0000', stroke: 'none' } })
    })
    const saved = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    const on = await page.evaluate(() => {
      window.svgEditor.commands.run('tool_grayscale_view')
      return {
        filter: getComputedStyle(document.getElementById('svgcontent')).filter,
        pressed: document.getElementById('tool_grayscale_view').hasAttribute('pressed'),
        svg: window.svgEditor.svgCanvas.getSvgString()
      }
    })
    expect(on.filter).toBe('grayscale(1)')
    expect(on.pressed).toBe(true)
    expect(on.svg).toBe(saved)
    const off = await page.evaluate(() => {
      window.svgEditor.commands.run('tool_grayscale_view')
      return getComputedStyle(document.getElementById('svgcontent')).filter
    })
    expect(off).toBe('none')
  })
})
