import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Curvature tool is a registered tool over a pure draft (core/curvature-tool.ts, core/curvature-draft.ts) and the local
// circle rule (core/curvature-spline.ts); their geometry has unit tests. Checked here is the wiring in the real editor: the
// keys, the modifiers, the preview, editing the selected path, undo, and that the saved drawing stays healthy.
test.describe('Curvature tool', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title></g>
    </svg>`)
  })

  const pointer = (page, specs) => page.evaluate((s) => window.svgEditor.automation.pointer(s), specs)
  const click = (page, x, y, mods) => pointer(page, [{ kind: 'click', x, y, mods }])
  const drag = (page, from, to, mods) => pointer(page, [{ kind: 'drag', x: from[0], y: from[1], to: { x: to[0], y: to[1] }, mods }])
  const curvature = (page) => page.evaluate(() => window.svgEditor.commands.run('tool_curvature'))
  const key = (page, combo) => page.evaluate((c) => window.svgEditor.automation.key(c), combo)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const paths = (page) => page.locator('#svgcontent g.layer > path')
  const dOf = (page) => paths(page).last().getAttribute('d')
  const anchors = (page) => page.evaluate(() => {
    const d = [...document.querySelectorAll('#svgcontent g.layer > path')].at(-1).getAttribute('d')
    return (d.match(/-?\d+\.?\d*/g) ?? []).length
  })

  test('clicks add points, Enter finishes: one smooth path, one undo step, nothing written before', async ({ page }) => {
    const before = await undoSize(page)
    await curvature(page)
    await click(page, 100, 200)
    await click(page, 200, 100)
    await click(page, 300, 200)
    expect(await undoSize(page)).toBe(before)
    await expect(paths(page)).toHaveCount(0)
    await expect(page.locator('#curvature_preview')).toHaveCount(1)
    await key(page, 'enter')
    await expect(paths(page)).toHaveCount(1)
    expect(await dOf(page)).toContain('C')
    expect(await undoSize(page)).toBe(before + 1)
    await expect(page.locator('#curvature_preview')).toHaveCount(0)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await expect(paths(page)).toHaveCount(0)
  })

  test('Backspace takes the last point out before it is finished', async ({ page }) => {
    await curvature(page)
    await click(page, 100, 200)
    await click(page, 200, 100)
    await click(page, 300, 200)
    await key(page, 'backspace')
    await key(page, 'enter')
    await expect(paths(page)).toHaveCount(1)
    // two points left: a line between them
    expect(await dOf(page)).toMatch(/^M100,?\s?200\s?L200,?\s?100$/)
  })

  test('Shift-click places a smooth stop: the next point leaves the segment into it alone', async ({ page }) => {
    await curvature(page)
    await click(page, 100, 300)
    await click(page, 200, 200)
    await click(page, 300, 220, { shift: true })
    await key(page, 'enter')
    const short = await dOf(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await curvature(page)
    await click(page, 100, 300)
    await click(page, 200, 200)
    await click(page, 300, 220, { shift: true })
    await click(page, 360, 360)
    await key(page, 'enter')
    await expect(paths(page)).toHaveCount(2)
    // the two segments up to the stop are the ones it had as the last point
    expect((await dOf(page)).startsWith(short)).toBe(true)
  })

  test('clicking the first point closes the path', async ({ page }) => {
    await curvature(page)
    await click(page, 100, 200)
    await click(page, 200, 100)
    await click(page, 300, 200)
    await click(page, 100, 200)
    await expect(paths(page)).toHaveCount(1)
    expect(await dOf(page)).toMatch(/Z\s*$/i)
  })

  test('with the finished path selected, dragging one of its points moves only the two segments beside it', async ({ page }) => {
    await curvature(page)
    for (const [x, y] of [[100, 300], [200, 200], [300, 300], [400, 200], [500, 300]]) await click(page, x, y)
    await key(page, 'enter')
    const before = await dOf(page)
    await curvature(page)
    await drag(page, [300, 300], [300, 340])
    const after = await dOf(page)
    expect(after).not.toBe(before)
    expect(await paths(page)).toHaveCount(1)
    // the first segment is a function of points 0-2 only: untouched by a move of point 2
    const first = (d) => d.split('C')[1]?.split(/[A-Z]/)[0]?.trim()
    expect(first(after)).toBe(first(before))
  })

  test('a drawing made with the tool is structurally healthy and the comb view can be toggled', async ({ page }) => {
    await curvature(page)
    for (const [x, y] of [[100, 300], [200, 200], [300, 300]]) await click(page, x, y)
    await key(page, 'enter')
    await page.evaluate(() => window.svgEditor.commands.run('view_curvature_comb'))
    await expect(page.locator('#curvatureComb path')).toHaveCount(2)
    await page.evaluate(() => window.svgEditor.commands.run('view_curvature_comb'))
    await expect(page.locator('#curvatureComb path')).toHaveCount(0)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    expect(await anchors(page)).toBeGreaterThan(4)
  })

  test('undo while drawing takes back the last point, not an earlier step; redo puts it back', async ({ page }) => {
    await curvature(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await key(page, 'enter') // one earlier step
    const steps = await undoSize(page)
    await curvature(page)
    await click(page, 100, 250)
    await click(page, 200, 250)
    await click(page, 300, 300)
    await key(page, 'mod+z')
    await expect(paths(page)).toHaveCount(1)
    await key(page, 'mod+z')
    await key(page, 'mod+y')
    await key(page, 'enter')
    await expect(paths(page)).toHaveCount(2)
    expect(await anchors(page)).toBeGreaterThan(2)
    expect(await dOf(page)).not.toContain('300')
    expect(await undoSize(page)).toBe(steps + 1)
  })
})
