import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Pencil as a registered tool: live fit, modifiers (Shift line, Alt smooth / free line / close), redraw the selected path,
// join another selected path, Keep selected, pen pressure and the options bar.
test.describe('Pencil tool', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.svgCanvas.getCurConfig().pencilStabilization = 0
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <path id="a" d="M100,200 L300,200" fill="none" stroke="#ff0000" stroke-width="3"/>
        <path id="b" d="M310,200 L500,200" fill="none" stroke="#0000ff" stroke-width="3"/>
      </g></svg>`)
  })

  const strokeOf = (verts, step = 3) => {
    const pts = []
    for (let i = 0; i + 1 < verts.length; i++) {
      const [a, b] = [verts[i], verts[i + 1]]
      const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step))
      for (let k = 0; k < n; k++) pts.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n })
    }
    pts.push(verts[verts.length - 1])
    return pts
  }
  const pencil = (page) => page.evaluate(() => window.svgEditor.commands.run('tool_fhpath'))
  const select = (page, ...ids) => page.evaluate((list) => window.svgEditor.svgCanvas.selectOnly(list.map((i) => document.getElementById(i)), true), ids)
  const gesture = (page, pts, { down, up } = {}) => page.evaluate(([p, d, u]) => window.svgEditor.automation.pointer([
    { kind: 'down', ...p[0], mods: d },
    ...p.slice(1, -1).map((q) => ({ kind: 'move', ...q, mods: d })),
    { kind: 'up', ...p[p.length - 1], mods: u }
  ]), [pts, down, up])
  const paths = (page) => page.locator('#svgcontent g.layer > path')
  const nums = async (page, id) => (await page.locator(`#svgcontent #${id}`).getAttribute('d')).match(/-?\d+(?:\.\d+)?/g).map(Number)
  const lastD = (page) => paths(page).last().getAttribute('d')

  test('the fitted curve is previewed while drawing', async ({ page }) => {
    await pencil(page)
    const pts = strokeOf([{ x: 100, y: 300 }, { x: 220, y: 100 }, { x: 340, y: 300 }])
    await page.evaluate(([p]) => window.svgEditor.automation.pointer([{ kind: 'down', ...p[0] }, ...p.slice(1, 40).map((q) => ({ kind: 'move', ...q }))]), [pts])
    const live = await page.evaluate(() => document.querySelector('#toolOverlay #pencil_preview')?.getAttribute('d') ?? '')
    expect(live).toMatch(/C/) // already cubics, not a polyline of L segments
    expect(live).not.toMatch(/L.*L.*L/)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'up', x: 340, y: 300 }]))
  })

  test('Shift draws a straight line in 45° steps', async ({ page }) => {
    await pencil(page)
    await gesture(page, [{ x: 100, y: 300 }, { x: 160, y: 310 }, { x: 220, y: 330 }, { x: 260, y: 355 }], { down: { shift: true } })
    const d = await lastD(page)
    const [x1, y1, x2, y2] = d.match(/-?\d+(?:\.\d+)?/g).map(Number)
    expect(Math.hypot(x2 - x1, y2 - y1)).toBeGreaterThan(100)
    expect(Math.abs(Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI)).toBeCloseTo(0, 0) // nearest 45° step to a shallow stroke
  })

  test('Alt at the press with nothing to smooth draws a free straight line', async ({ page }) => {
    await pencil(page)
    await gesture(page, [{ x: 100, y: 300 }, { x: 160, y: 310 }, { x: 220, y: 330 }, { x: 260, y: 355 }], { down: { alt: true } })
    const d = await lastD(page)
    expect(d).toMatch(/^M[^C]*L[^LC]*$/)
    const [, , x2, y2] = d.match(/-?\d+(?:\.\d+)?/g).map(Number)
    expect([x2, y2]).toEqual([260, 355])
  })

  test('Alt when you let go closes the stroke', async ({ page }) => {
    await pencil(page)
    await gesture(page, strokeOf([{ x: 100, y: 300 }, { x: 220, y: 100 }, { x: 340, y: 300 }]), { up: { alt: true } })
    expect(await lastD(page)).toMatch(/Z\s*$/i)
  })

  test('a stroke ending near its start closes without Alt', async ({ page }) => {
    await pencil(page)
    await gesture(page, strokeOf([{ x: 200, y: 300 }, { x: 320, y: 300 }, { x: 320, y: 400 }, { x: 200, y: 400 }, { x: 200, y: 304 }]))
    expect(await lastD(page)).toMatch(/Z\s*$/i)
  })

  test('drawing over the selected path redraws that part of it', async ({ page }) => {
    await select(page, 'a')
    await pencil(page)
    await gesture(page, strokeOf([{ x: 150, y: 201 }, { x: 200, y: 140 }, { x: 250, y: 201 }]))
    await expect(paths(page)).toHaveCount(2) // no new path
    const n = await nums(page, 'a')
    expect(n.slice(0, 2)).toEqual([100, 200]) // the ends stay
    expect(n.slice(-2)).toEqual([300, 200])
    expect(Math.min(...n.filter((_, i) => i % 2 === 1))).toBeLessThan(160) // and the middle now bulges up
  })

  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())

  // A press that never became a drag (core/pointer-intent.ts) writes nothing, whatever it lands on.
  for (const [where, from, to, mods] of [
    ['just off the selected path', { x: 150, y: 206 }, { x: 150, y: 206 }],
    ['just past an end of the selected path', { x: 304, y: 201 }, { x: 304, y: 201 }],
    ['on empty canvas with a wobble', { x: 200, y: 350 }, { x: 202, y: 351 }],
    ['with Shift and a wobble', { x: 200, y: 350 }, { x: 202, y: 351 }, { shift: true }]
  ]) {
    test(`a click ${where} draws nothing`, async ({ page }) => {
      await select(page, 'a')
      await pencil(page)
      const before = await undoSize(page)
      await gesture(page, [from, to], { down: mods })
      await expect(paths(page)).toHaveCount(2)
      expect(await nums(page, 'a')).toEqual([100, 200, 300, 200])
      expect(await undoSize(page)).toBe(before)
      await expect(page.locator('#pencil_preview')).toHaveCount(0)
    })
  }

  test('a stroke that starts near the selected path and ends away from it starts where the pen went down', async ({ page }) => {
    await select(page, 'a')
    await pencil(page)
    await gesture(page, strokeOf([{ x: 150, y: 209 }, { x: 150, y: 350 }]))
    await expect(paths(page)).toHaveCount(3)
    expect((await lastD(page)).match(/-?\d+(?:\.\d+)?/g).map(Number).slice(0, 2)).toEqual([150, 209])
    expect(await nums(page, 'a')).toEqual([100, 200, 300, 200])
  })

  test('a redraw pressed beside the path starts on it', async ({ page }) => {
    await select(page, 'a')
    await pencil(page)
    await gesture(page, strokeOf([{ x: 150, y: 208 }, { x: 200, y: 140 }, { x: 250, y: 201 }]))
    await expect(paths(page)).toHaveCount(2)
    const d = await page.locator('#svgcontent #a').getAttribute('d')
    const seam = await page.evaluate(() => {
      const el = document.getElementById('a')
      const points = Array.from({ length: 400 }, (_, i) => el.getPointAtLength(el.getTotalLength() * i / 399))
      return Math.max(...points.filter((p) => p.x < 145).map((p) => Math.abs(p.y - 200)))
    })
    expect(seam, d).toBeLessThan(0.5) // the part before the redraw is still the straight line, up to a seam on it
  })

  test('with Edit within at 0 the same stroke is a new path', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.configObj.pref('pencil_edit_within', 0, true))
    await select(page, 'a')
    await pencil(page)
    await gesture(page, strokeOf([{ x: 150, y: 201 }, { x: 200, y: 140 }, { x: 250, y: 201 }]))
    await expect(paths(page)).toHaveCount(3)
    expect(await nums(page, 'a')).toEqual([100, 200, 300, 200])
  })

  test('a stroke carrying a path on and ending on another selected path joins the two into one', async ({ page }) => {
    await select(page, 'a', 'b')
    await pencil(page)
    await gesture(page, [...strokeOf([{ x: 300, y: 200 }, { x: 305, y: 240 }, { x: 310, y: 200 }], 2), ...Array(8).fill({ x: 310, y: 200 })])
    await expect(paths(page)).toHaveCount(1)
    const n = await nums(page, 'a')
    expect(n.slice(0, 2)).toEqual([100, 200])
    expect(n.slice(-2)).toEqual([500, 200])
    // one undo step takes the join back
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    await expect(paths(page)).toHaveCount(2)
  })

  test('Keep selected off leaves nothing selected and the pencil armed', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.configObj.pref('pencil_keep_selected', false, true))
    await pencil(page)
    await gesture(page, strokeOf([{ x: 100, y: 300 }, { x: 220, y: 100 }]))
    await expect(paths(page)).toHaveCount(3)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).length)).toBe(0)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('fhpath')
  })

  test('Fill gives a new stroke the current fill', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.configObj.pref('pencil_fill', true, true))
    await pencil(page)
    await gesture(page, strokeOf([{ x: 200, y: 300 }, { x: 320, y: 300 }, { x: 320, y: 400 }, { x: 200, y: 400 }, { x: 200, y: 304 }]))
    expect(await paths(page).last().getAttribute('fill')).not.toBe('none')
  })

  test('a pen pressed unevenly draws a variable-width stroke', async ({ page }) => {
    // test-only: a pointer event with the pen's pressure goes out just before each mouse event, as a browser sends them
    await page.evaluate(() => {
      const root = document.querySelector('#svgroot')
      const fire = (e) => {
        const type = e.type === 'mousedown' ? 'pointerdown' : e.type === 'mousemove' ? 'pointermove' : null
        if (!type) return
        root.dispatchEvent(new PointerEvent(type, {
          bubbles: true, clientX: e.clientX, clientY: e.clientY, pointerType: 'pen', buttons: 1, pressure: Math.min(1, Math.max(0.1, (e.clientX % 400) / 300))
        }))
      }
      for (const t of ['mousedown', 'mousemove']) document.addEventListener(t, fire, true)
    })
    await pencil(page)
    await gesture(page, strokeOf([{ x: 100, y: 300 }, { x: 400, y: 300 }]))
    const el = paths(page).last()
    await expect(el).toHaveAttribute('se:width-profile', /.+/)
    await expect(el).toHaveAttribute('se:taper-d', /.+/)
  })

  test('the options bar has the pencil settings, and they are stored', async ({ page }) => {
    await pencil(page)
    const ids = await page.evaluate(() => window.svgEditor.svgCanvas.getToolOptions().map((o) => o.id))
    expect(ids).toEqual(expect.arrayContaining(['fidelity', 'stabilization', 'liveFit', 'fill', 'keepSelected', 'closeWithin', 'editWithin', 'altSmooth']))
    await page.evaluate(() => window.svgEditor.svgCanvas.setToolOption('closeWithin', 20))
    expect(await page.evaluate(() => Number(window.svgEditor.configObj.pref('pencil_close_within')))).toBe(20)
  })

  test('every stroke leaves a healthy drawing', async ({ page }) => {
    await pencil(page)
    await gesture(page, strokeOf([{ x: 100, y: 300 }, { x: 220, y: 100 }, { x: 340, y: 300 }]), { up: { alt: true } })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })
})
