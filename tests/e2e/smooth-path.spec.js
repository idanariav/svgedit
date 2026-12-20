import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openPanel } from './helpers.js'

// Smooth Path (core/path-simplify.ts, <se-smooth-path-settings>) on what the unit tests cannot reach: a tapered stroke (its
// outline is built by paper.js), and the popover on a group (a tracing) and on a multi-selection, with its anchor count.

/** In the page: a wobbly open path of 61 anchors, offset by `dy`. */
const wobbly = (id, dy = 0, attr = {}) => {
  const c = window.svgEditor.svgCanvas
  const pts = []
  for (let i = 0; i <= 60; i++) pts.push([40 + i * 4, 60 + dy + Math.sin(i * 1.9) * 0.5])
  return c.addSVGElementsFromJson({ element: 'path', attr: { id, d: `M${pts.map((p) => p.join(',')).join(' L')}`, fill: 'none', stroke: '#000000', 'stroke-width': 6, ...attr } })
}

test.describe('Smooth Path', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('a tapered stroke smooths its centerline and stays tapered; one undo step', async ({ page }) => {
    const result = await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      const el = make('taper')
      c.selectOnly([el], true)
      c.applyTaperStroke({ start: 100, end: 0 })
      const centerline = el.getAttribute('se:taper-d')
      const steps = c.undoMgr.getUndoStackSize()
      const stats = c.previewSmoothPath(0.4)
      c.commitSmoothPath()
      return {
        stats,
        steps: c.undoMgr.getUndoStackSize() - steps,
        label: c.undoMgr.getNextUndoCommandText(),
        changed: el.getAttribute('se:taper-d') !== centerline,
        tapered: el.hasAttribute('se:taper-d') && el.getAttribute('stroke') === 'none'
      }
    }, { wobblySrc: wobbly.toString() })
    expect(result.stats.before).toBe(61)
    expect(result.stats.after).toBeLessThan(10)
    expect(result).toMatchObject({ steps: 1, label: 'Smooth path', changed: true, tapered: true })
  })

  test('on a group the Object panel popover smooths every path in it and shows the count', async ({ page }) => {
    await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      make('a', 0)
      make('b', 40)
      c.selectOnly([document.getElementById('a'), document.getElementById('b')], true)
      c.groupSelectedElements()
    }, { wobblySrc: wobbly.toString() })
    await openPanel(page, 'arrange')
    const popover = page.locator('#tool_smooth_path')
    await expect(popover).toBeVisible()
    await popover.locator('button.trigger').click()
    await expect(popover.locator('#smooth_stats')).toHaveText(/^2 paths · Anchors 122 → \d+$/)
    const steps = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await popover.locator('button.apply').click()
    const after = await page.evaluate(() => ({
      steps: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize(),
      a: document.getElementById('a').getAttribute('d').length,
      b: document.getElementById('b').getAttribute('d').length
    }))
    expect(after.steps).toBe(steps + 1)
    expect(after.a).toBeLessThan(200)
    expect(after.b).toBeLessThan(200)
  })

  test('a multi-selection gets the popover in the Combine row; closing it without Apply changes nothing', async ({ page }) => {
    const before = await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      const a = make('a', 0)
      const r = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r', x: 40, y: 200, width: 40, height: 40, fill: '#ff0000' } })
      c.selectOnly([a, r], true)
      return a.getAttribute('d')
    }, { wobblySrc: wobbly.toString() })
    await openPanel(page, 'combine')
    const popover = page.locator('#tool_smooth_path_multi')
    await expect(popover).toBeVisible()
    await popover.locator('button.trigger').click()
    await expect(popover.locator('#smooth_stats')).toHaveText(/^Anchors 61 → \d+$/)
    await page.keyboard.press('Escape')
    await expect(popover.locator('#options-container')).toBeHidden()
    expect(await page.evaluate(() => document.getElementById('a').getAttribute('d'))).toBe(before)
  })
})
