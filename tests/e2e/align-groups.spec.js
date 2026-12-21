import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Align and distribute read the stroked box. A group's box includes what its children's strokes paint, so a group with a
// heavily stroked child lines up by its painted edge, not by the edge of the geometry under the stroke.
test.describe('Align with groups', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
      <g id="grp"><rect x="100" y="50" width="40" height="30" fill="none" stroke="#000" stroke-width="20"/></g>
      <rect id="plain" x="30" y="200" width="40" height="30" fill="none" stroke="#000" stroke-width="2"/>
    </g></svg>`)
  })

  const box = (page, id) => page.evaluate((i) => {
    const b = window.svgEditor.svgCanvas.getStrokedBBox([document.getElementById(i)])
    return { x: b.x, y: b.y, w: b.width, h: b.height }
  }, id)

  test("the group's stroked box is its child's painted box", async ({ page }) => {
    expect(await box(page, 'grp')).toEqual({ x: 90, y: 40, w: 60, h: 50 })
  })

  test('aligning left lines up the painted edges', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly(['grp', 'plain'].map((id) => document.getElementById(id)))
      c.alignSelectedElements('l', 'selected')
    })
    const [g, p] = [await box(page, 'grp'), await box(page, 'plain')]
    expect(g.x).toBeCloseTo(p.x, 1)
    expect(p.x).toBeCloseTo(29, 1) // the plain rect did not move: its own stroke is 1 each side
  })
})

// A move is one undo step. A selection that mixes shapes the placement policy writes on the model with ones it leaves to the
// DOM (text) used to push two steps, so one Undo left the shapes aligned and the text not.
test.describe('Align and undo', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
      <rect id="box" x="100" y="50" width="40" height="30" fill="#f00"/>
      <ellipse id="ell" cx="300" cy="150" rx="30" ry="20" fill="#0f0"/>
      <text id="txt" x="300" y="420" font-size="24">Hello</text>
    </g></svg>`)
  })

  const tops = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    return ['box', 'ell', 'txt'].map((id) => Math.round(c.getStrokedBBox([document.getElementById(id)]).y))
  })

  for (const command of ['align_middle', 'align_top']) {
    test(`${command} on shapes and text is one undo step`, async ({ page }) => {
      const before = await tops(page)
      const steps = await page.evaluate((command) => {
        const c = window.svgEditor.svgCanvas
        c.selectOnly(['box', 'ell', 'txt'].map((id) => document.getElementById(id)))
        const n = c.undoMgr.getUndoStackSize()
        window.svgEditor.commands.run(command)
        return c.undoMgr.getUndoStackSize() - n
      }, command)
      expect(steps).toBe(1)
      expect(await tops(page)).not.toEqual(before)

      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect(await tops(page)).toEqual(before)
    })
  }
})

// An insert that centres what it inserted is one undo step: the insert itself was never recorded, so Undo took the centring
// back and left the image (or the pasted drawing) where it was put.
test.describe('Insert and undo', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC'
  const EXTERNAL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"><rect x="0" y="0" width="30" height="20" fill="#f00"/><circle cx="60" cy="40" r="15" fill="#00f"/></svg>'

  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  const stepsAndUndo = (page, insert) => page.evaluate(async (insert) => {
    const ed = window.svgEditor
    const c = ed.svgCanvas
    const count = () => c.getSvgContent().querySelectorAll('image, rect, circle, g[id^="g_"]').length
    const n0 = c.undoMgr.getUndoStackSize()
    const before = count()
    if (insert.kind === 'image') ed.leftPanel.handleImageImport({ detail: { trigger: 'ok', href: insert.href } })
    else ed.applyClipboardText(insert.text)
    await new Promise((resolve) => setTimeout(resolve, 500))
    const added = count() - before
    const steps = c.undoMgr.getUndoStackSize() - n0
    c.undoMgr.undo()
    return { added, steps, afterUndo: count() - before, still: c.undoMgr.getUndoStackSize() - n0 }
  }, insert)

  test('an inserted image is one undo step, and Undo removes it', async ({ page }) => {
    const r = await stepsAndUndo(page, { kind: 'image', href: PNG })
    expect(r.added).toBe(1)
    expect(r.steps).toBe(1)
    expect(r.afterUndo).toBe(0)
  })

  test('a pasted external SVG is one undo step, and Undo removes it', async ({ page }) => {
    const r = await stepsAndUndo(page, { kind: 'paste', text: EXTERNAL_SVG })
    expect(r.added).toBeGreaterThan(0)
    expect(r.steps).toBe(1)
    expect(r.afterUndo).toBe(0)
  })
})
