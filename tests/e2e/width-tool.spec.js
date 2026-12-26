import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Width tool: drag outward from a stroke to add a width point, drag a diamond along the path to slide it,
// Delete removes it; the profile presets are in the taper popover. One undo step per gesture.
test.describe('Width tool', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <line id="ln" x1="100" y1="200" x2="500" y2="200" stroke="#000000" stroke-width="10" fill="none"/>
        <path id="curve" d="M100,360 C200,260 400,460 500,360" stroke="#000000" stroke-width="10" fill="none"/>
        <rect id="box" x="540" y="100" width="60" height="60" stroke="#000000" stroke-width="4" fill="#cccccc"/>
      </g>
    </svg>`)
  })

  const tool = (page) => page.evaluate(() => window.svgEditor.commands.run('tool_width'))
  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const drag = (page, from, to, mods) => page.evaluate(([a, b, m]) => window.svgEditor.automation.pointer([{ kind: 'drag', ...a, to: b, steps: 12, mods: m }]), [from, to, mods])
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const profile = (page, id) => page.evaluate((i) => {
    const el = document.getElementById(i)
    const v = el?.getAttribute('se:width-profile')
    return v ? v.split(';').map((p) => p.split(':').map(Number)) : null
  }, id)

  test('the tool is in the left panel and arms its mode', async ({ page }) => {
    await page.evaluate(() => document.querySelector('#tool_width').click())
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('width')
  })

  test('dragging outward from a line adds a width point, symmetric, in one undo step', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    const undo0 = await undoSize(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    const p = await profile(page, 'ln')
    expect(p).toHaveLength(3)
    expect(p[1][0]).toBeCloseTo(0.5, 2)
    expect(p[1][1]).toBeCloseTo(6, 1) // 30 out / half of the width 5
    expect(p[1][2]).toBeCloseTo(6, 1)
    expect(await page.evaluate(() => document.getElementById('ln').tagName)).toBe('path')
    expect(await undoSize(page)).toBe(undo0 + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.getElementById('ln').tagName)).toBe('line')
  })

  test('Alt changes only the side being dragged', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 }, { alt: true })
    const p = await profile(page, 'ln')
    // Travelling +x with y down, "left" is up: dragging up widens the left side only.
    expect(p[1][1]).toBeCloseTo(6, 1)
    expect(p[1][2]).toBeCloseTo(1, 1)
  })

  test('dragging a width point slides it along the path', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 180 })
    const before = await profile(page, 'ln')
    await drag(page, { x: 300, y: 200 }, { x: 400, y: 200 })
    const after = await profile(page, 'ln')
    expect(after).toHaveLength(3)
    expect(after[1][0]).toBeCloseTo(0.75, 2)
    expect(after[1][1]).toBeCloseTo(before[1][1], 3) // the width moved with it
  })

  test('dragging a side handle of an existing point changes its width', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 180 }) // width 4 each side at x=300
    await drag(page, { x: 300, y: 180 }, { x: 300, y: 160 })
    const p = await profile(page, 'ln')
    expect(p).toHaveLength(3)
    expect(p[1][1]).toBeCloseTo(8, 1)
    expect(p[1][2]).toBeCloseTo(8, 1)
  })

  test('a click selects a width point without changing the drawing, and Delete removes it', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    const undo0 = await undoSize(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 300, y: 200 }]))
    expect(await undoSize(page)).toBe(undo0)
    await page.evaluate(() => window.svgEditor.automation.key('Delete'))
    expect(await profile(page, 'ln')).toHaveLength(2)
    expect(await undoSize(page)).toBe(undo0 + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await profile(page, 'ln')).toHaveLength(3)
  })

  const bar = (page) => page.evaluate(() => Object.fromEntries(window.svgEditor.svgCanvas.getToolOptions().map((o) => [o.id, o.value])))
  const setOpt = (page, id, value) => page.evaluate(([i, v]) => window.svgEditor.svgCanvas.setToolOption(i, v), [id, value])

  test('a double-click on a stroke makes a width point there, selected, in one undo step', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    const undo0 = await undoSize(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'dblclick', x: 200, y: 200 }]))
    const p = await profile(page, 'ln')
    expect(p).toHaveLength(3)
    expect(p[1][0]).toBeCloseTo(0.25, 2)
    expect(p[1][1]).toBeCloseTo(1, 2) // the width it already had there
    expect(await undoSize(page)).toBe(undo0 + 1)
    expect((await bar(page)).pos).toBeCloseTo(25, 0) // and it is the selected point: the bar shows it
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.getElementById('ln').tagName)).toBe('line')
  })

  test('a single click on the stroke makes nothing; the bar has no point to show', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    const undo0 = await undoSize(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 200, y: 200 }]))
    expect(await profile(page, 'ln')).toBeNull()
    expect(await undoSize(page)).toBe(undo0)
    expect(await bar(page)).toEqual({})
  })

  test('the numbers of the selected width point are on the options bar and each edit is one undo step', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 300, y: 200 }]))
    const o = await bar(page)
    expect(o.pos).toBeCloseTo(50, 0)
    expect(o.left).toBeCloseTo(30, 1) // 6 × half the stroke width (5)
    expect(o.right).toBeCloseTo(30, 1)
    expect(o.total).toBeCloseTo(60, 1)

    const undo0 = await undoSize(page)
    await setOpt(page, 'left', 10)
    let p = await profile(page, 'ln')
    expect(p[1][1]).toBeCloseTo(2, 2)
    expect(p[1][2]).toBeCloseTo(6, 2)
    expect(await undoSize(page)).toBe(undo0 + 1)

    await setOpt(page, 'linked', true)
    await setOpt(page, 'right', 20)
    p = await profile(page, 'ln')
    expect(p[1][1]).toBeCloseTo(4, 2)
    expect(p[1][2]).toBeCloseTo(4, 2)

    await setOpt(page, 'pos', 75)
    p = await profile(page, 'ln')
    expect(p[1][0]).toBeCloseTo(0.75, 3)
    expect(p).toHaveLength(3)

    await setOpt(page, 'total', 20) // 4 + 4 = 8 → 20, the sides stay equal
    p = await profile(page, 'ln')
    expect(p[1][1]).toBeCloseTo(2, 2)
    expect(p[1][2]).toBeCloseTo(2, 2)
    expect(await undoSize(page)).toBe(undo0 + 4)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect((await profile(page, 'ln'))[1][1]).toBeCloseTo(4, 2)
  })

  test('Adjust adjoining changes the nearest points in proportion', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 300, y: 200 }]))
    await setOpt(page, 'adjoining', true)
    await setOpt(page, 'total', 120) // the sides 30 + 30 → 60 + 60: twice as wide, so the two ends too
    const p = await profile(page, 'ln')
    expect(p[1][1]).toBeCloseTo(12, 1)
    expect(p[0][1]).toBeCloseTo(2, 2)
    expect(p[2][1]).toBeCloseTo(2, 2)
  })

  test('an edit that changes nothing, or a number that is not one, records no step', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 300, y: 200 }]))
    const undo0 = await undoSize(page)
    await setOpt(page, 'left', 30)
    await setOpt(page, 'left', Number.NaN)
    expect(await undoSize(page)).toBe(undo0)
  })

  test('a curve and a press away from any stroke', async ({ page }) => {
    await select(page, 'curve')
    await tool(page)
    const undo0 = await undoSize(page)
    await drag(page, { x: 20, y: 20 }, { x: 60, y: 60 }) // nowhere
    expect(await undoSize(page)).toBe(undo0)
    await drag(page, { x: 300, y: 360 }, { x: 300, y: 330 })
    expect(await profile(page, 'curve')).toHaveLength(3)
    expect(await undoSize(page)).toBe(undo0 + 1)
  })

  test('a shape that cannot take a profile is left alone', async ({ page }) => {
    await select(page, 'box')
    await tool(page)
    const undo0 = await undoSize(page)
    await drag(page, { x: 540, y: 130 }, { x: 520, y: 130 })
    expect(await undoSize(page)).toBe(undo0)
    expect(await profile(page, 'box')).toBeNull()
  })

  test('the cursor says what a press would do: add a point on the stroke, grab a diamond, nothing elsewhere', async ({ page }) => {
    await tool(page)
    await select(page, 'ln')
    const move = (x, y) => page.evaluate(([px, py]) => window.svgEditor.automation.pointer([{ kind: 'move', x: px, y: py }]), [x, y])
    const hint = () => page.evaluate(() => window.svgEditor.svgCanvas.getCursorHint())
    const cursor = () => page.evaluate(() => window.svgEditor.workarea.style.cursor)
    await move(300, 380)
    expect(await hint()).toBeNull()
    const plain = await cursor()
    await move(300, 200)
    expect(await hint()).toBe('add')
    const adding = await cursor()
    expect(adding).not.toBe(plain)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    await move(300, 200)
    expect(await hint()).toBe('grab')
    expect(await cursor()).toBe('grab')
    await move(300, 380)
    expect(await cursor()).toBe(plain)
  })

  test('Escape mid-drag puts the stroke back', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'down', x: 300, y: 200 }, { kind: 'move', x: 300, y: 170 }]))
    expect(await profile(page, 'ln')).not.toBeNull()
    await page.evaluate(() => window.svgEditor.svgCanvas.cancelGesture())
    expect(await page.evaluate(() => document.getElementById('ln').tagName)).toBe('line')
  })

  test('an overlay of diamonds shows for the stroke and goes with the tool', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'move', x: 200, y: 200 }]))
    await expect(page.locator('#toolOverlay path')).not.toHaveCount(0)
    await page.evaluate(() => window.svgEditor.svgCanvas.setMode('select'))
    await expect(page.locator('#toolOverlay path')).toHaveCount(0)
  })

  test('a moved or scaled profiled stroke keeps its profile and its centerline', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setMode('select')
      c.selectOnly([document.getElementById('ln')], true)
      c.moveSelectedElements(20, 30, true)
    })
    const a = await page.evaluate(() => {
      const el = document.getElementById('ln')
      return { src: el.getAttribute('se:taper-d'), profile: el.getAttribute('se:width-profile') }
    })
    expect(a.src.replace(/\s+/g, '')).toBe('M120,230L520,230')
    expect(a.profile).toMatch(/^0:1:1;0\.5:/)
  })

  const has = (page, id) => page.evaluate((i) => Boolean(document.getElementById(i)), id)
  const del = (page) => page.evaluate(() => window.svgEditor.automation.key('Delete'))
  const click = (page, x, y) => page.evaluate(([px, py]) => window.svgEditor.automation.pointer([{ kind: 'click', x: px, y: py }]), [x, y])
  const undo = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
  const handles = (page) => page.locator('#toolOverlay circle')

  test('Delete on a selected point that cannot go keeps the stroke', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    const undo0 = await undoSize(page)
    await click(page, 100, 200) // the end diamond of a plain stroke
    await del(page)
    expect(await has(page, 'ln')).toBe(true)
    expect(await undoSize(page)).toBe(undo0)
    await page.evaluate(() => window.svgEditor.svgCanvas.applyWidthProfile([[0, 0, 0], [1, 1, 1]]))
    await click(page, 500, 200) // one of the two points of a profile
    await del(page)
    expect(await profile(page, 'ln')).toEqual([[0, 0, 0], [1, 1, 1]])
  })

  test('after an undo, Delete removes the point that is still selected, not the one now at its place in the list', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 400, y: 200 }, { x: 400, y: 170 }) // A at 0.75
    await drag(page, { x: 200, y: 200 }, { x: 200, y: 180 }) // B at 0.25
    await click(page, 400, 200) // A selected
    await undo(page) // B goes
    await del(page)
    expect(await profile(page, 'ln')).toEqual([[0, 1, 1], [1, 1, 1]])
  })

  test('the selected point stays selected when its move is undone', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    await drag(page, { x: 300, y: 200 }, { x: 400, y: 200 })
    await undo(page)
    await del(page)
    expect(await profile(page, 'ln')).toEqual([[0, 1, 1], [1, 1, 1]])
  })

  test('Delete leaves the width points of a stroke that is no longer selected', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    await select(page, 'curve')
    await del(page)
    expect(await profile(page, 'ln')).toHaveLength(3)
  })

  test('the points stay on show after a gesture and follow an undo, without the pointer moving', async ({ page }) => {
    await select(page, 'ln')
    await tool(page)
    await drag(page, { x: 300, y: 200 }, { x: 300, y: 170 })
    await expect(handles(page)).toHaveCount(6)
    await click(page, 300, 200)
    await expect(handles(page)).toHaveCount(6)
    await undo(page)
    await expect(handles(page)).toHaveCount(4)
    await expect.poll(() => bar(page)).toEqual({})
  })

  test('a tapered stroke keeps its taper when a width point is added', async ({ page }) => {
    await select(page, 'ln')
    const id = await page.evaluate(() => window.svgEditor.svgCanvas.applyTaperStroke({ start: 100, end: 0 }).id)
    await tool(page)
    await drag(page, { x: 200, y: 200 }, { x: 200, y: 180 })
    const p = await profile(page, id)
    expect(p[0]).toEqual([0, 1, 1])
    expect(p.at(-1)).toEqual([1, 0, 0])
    // halfway, the three-point curve is three quarters wide
    expect(p.find((q) => Math.abs(q[0] - 0.5) < 1e-6)[1]).toBeCloseTo(0.75, 2)
    // and the round tip it was drawn with stays
    expect(await page.evaluate((i) => document.getElementById(i).getAttribute('stroke-linecap'), id)).toBe('round')
    expect(await page.evaluate((i) => document.getElementById(i).getBBox().x, id)).toBeCloseTo(95, 0)
  })

  test('each side of a step edits its own point', async ({ page }) => {
    await select(page, 'ln')
    await page.evaluate(() => window.svgEditor.svgCanvas.applyWidthProfile([[0, 1, 1], [0.5, 1, 1], [0.5, 3, 3], [1, 1, 1]]))
    await tool(page)
    await drag(page, { x: 300, y: 185 }, { x: 300, y: 175 }) // the handle of the wider half
    expect(await profile(page, 'ln')).toEqual([[0, 1, 1], [0.5, 1, 1], [0.5, 5, 5], [1, 1, 1]])
  })

  test('the presets in the taper popover profile the selected stroke', async ({ page }) => {
    await select(page, 'ln')
    await page.evaluate(() => {
      const btn = document.getElementById('tool_taper')
      btn.open() // fills the picker
      const sel = btn.shadowRoot.querySelector('#taper_preset')
      sel.value = 'lens'
      sel.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(await profile(page, 'ln')).toEqual([[0, 0, 0], [0.5, 1, 1], [1, 0, 0]])
    expect(await page.evaluate(() => document.getElementById('ln').getAttribute('se:taper'))).toBe('0,0')
  })

  test('the three-point taper is untouched: no profile is written, and the sliders replace a profile', async ({ page }) => {
    await select(page, 'ln')
    const taper = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.applyTaperStroke({ start: 100, end: 0 })
      window.__tapered = el.id // the sliders give a line a new id when they make it a path
      return { profile: el.getAttribute('se:width-profile'), taper: el.getAttribute('se:taper'), src: el.getAttribute('se:taper-d'), style: el.getAttribute('se:taper-style') }
    })
    expect(taper.profile).toBeNull()
    expect(taper.taper).toBe('100,0')
    expect(taper.src).toBe('M100,200 L500,200')
    expect(taper.style).toBe('10|#000000')
    // A profile on top of it, then the sliders again: the profile goes, the taper is back.
    await page.evaluate(() => window.svgEditor.svgCanvas.applyWidthProfile([[0, 0, 0], [0.5, 1, 1], [1, 0, 0]]))
    const id = await page.evaluate(() => window.__tapered)
    expect(await profile(page, id)).not.toBeNull()
    const again = await page.evaluate(() => {
      const el = window.svgEditor.svgCanvas.applyTaperStroke({ start: 50, end: 50 })
      return { profile: el.getAttribute('se:width-profile'), taper: el.getAttribute('se:taper') }
    })
    expect(again).toEqual({ profile: null, taper: '50,50' })
    // Removing a profile brings the plain stroke back.
    await page.evaluate(() => window.svgEditor.svgCanvas.applyWidthProfile([[0, 0, 0], [1, 1, 1]]))
    await page.evaluate(() => window.svgEditor.svgCanvas.removeTaperStroke())
    const plain = await page.evaluate(() => {
      const el = document.getElementById(window.__tapered)
      return { profile: el.getAttribute('se:width-profile'), stroke: el.getAttribute('stroke'), fill: el.getAttribute('fill'), d: el.getAttribute('d') }
    })
    expect(plain).toEqual({ profile: null, stroke: '#000000', fill: 'none', d: 'M100,200 L500,200' })
  })

  const addPath = (page, id, d) => page.evaluate(([i, data]) => {
    const c = window.svgEditor.svgCanvas
    c.addSVGElementsFromJson({ element: 'path', attr: { id: i, d: data, stroke: '#000000', 'stroke-width': 10, fill: 'none' } })
  }, [id, d])

  test('a path of several pieces takes width points on every piece', async ({ page }) => {
    await addPath(page, 'two', 'M100,60 L500,60 M100,130 L500,130')
    await select(page, 'two')
    await tool(page)
    await drag(page, { x: 300, y: 130 }, { x: 300, y: 115 }) // on the second piece
    const p = await profile(page, 'two')
    expect(p).toHaveLength(3)
    expect(p[1][0]).toBeCloseTo(0.5, 2)
    expect(p[1][1]).toBeCloseTo(3, 1)
    await drag(page, { x: 300, y: 60 }, { x: 400, y: 60 }) // the same point, grabbed on the first
    expect((await profile(page, 'two'))[1][0]).toBeCloseTo(0.75, 2)
  })

  test('the two ends of a closed path are widened together and do not slide', async ({ page }) => {
    await addPath(page, 'loop', 'M100,40 L300,40 L300,140 L100,140 Z')
    await page.evaluate(() => document.getElementById('loop').setAttribute('stroke-width', 40))
    await select(page, 'loop')
    await tool(page)
    await drag(page, { x: 200, y: 40 }, { x: 200, y: 5 })
    await drag(page, { x: 100, y: 60 }, { x: 100, y: 90 }) // the side handle at the seam
    let p = await profile(page, 'loop')
    expect(p[0][1]).toBeGreaterThan(2)
    expect(p.at(-1).slice(1)).toEqual(p[0].slice(1))
    await drag(page, { x: 100, y: 40 }, { x: 180, y: 40 }) // its diamond
    p = await profile(page, 'loop')
    expect([p[0][0], p.at(-1)[0]]).toEqual([0, 1])
  })

  test('the taper popover offers a closed width stroke profiles only, no Start / End', async ({ page }) => {
    await addPath(page, 'loop', 'M100,40 L300,40 L300,140 L100,140 Z')
    await select(page, 'loop')
    await page.evaluate(() => window.svgEditor.svgCanvas.applyWidthProfile([[0, 1, 1], [0.5, 2, 2], [1, 1, 1]]))
    const shown = await page.evaluate(() => {
      const root = document.querySelector('#tool_taper').shadowRoot
      root.querySelector('.trigger').click()
      return ['.row2', '.apply', '.remove'].map((s) => root.querySelector(s).style.display !== 'none')
    })
    expect(shown).toEqual([false, false, true])
  })

  test('a tapered connector keeps following the shape it is bound to', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = document.getElementById('ln')
      el.setAttributeNS('http://svg-edit.googlecode.com', 'se:bind-end', 'box')
      c.selectOnly([el], true)
      c.applyTaperStroke({ start: 100, end: 20 })
    })
    const end = () => page.evaluate(() => document.getElementById('ln').getAttribute('se:taper-d').match(/-?[\d.]+/g).map(Number).slice(2))
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('box')], true)
      c.moveSelectedElements([0], [200], true)
    })
    await expect.poll(async () => (await end())[1]).toBeGreaterThan(240)
    expect(await page.evaluate(() => document.getElementById('ln').getBBox().height)).toBeGreaterThan(40)
  })
})

// A stroke inside a transformed group: the point is added where the pointer is on the page, whether the group is entered or not.
test.describe('Width tool: a stroke inside a transformed group', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    // on the page the line runs (200,200) → (500,200); stroke 5 × 2 = 10 wide
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <g id="grp" transform="translate(100 100) scale(2)"><line id="ln" x1="50" y1="50" x2="200" y2="50" stroke="#000000" stroke-width="5" fill="none"/></g>
      </g>
    </svg>`)
  })

  for (const entered of [false, true]) {
    test(`dragging outward from the stroke adds a width point where it was pressed (group ${entered ? 'entered' : 'not entered'})`, async ({ page }) => {
      await page.evaluate((enter) => {
        const c = window.svgEditor.svgCanvas
        if (enter) c.setContext('grp')
        c.selectOnly([document.getElementById('ln')], true)
        return window.svgEditor.commands.run('tool_width')
      }, entered)
      await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 350, y: 200, to: { x: 350, y: 170 }, steps: 12 }]))
      const p = await page.evaluate(() => document.getElementById('ln')?.getAttribute('se:width-profile')?.split(';').map((s) => s.split(':').map(Number)) ?? null)
      expect(p).toHaveLength(3)
      expect(p[1][0]).toBeCloseTo(0.5, 2) // halfway along the line
      // 30 page units out is 15 in the group's units; the half width is 2.5 there: 6 times it
      expect(p[1][1]).toBeCloseTo(6, 1)
      expect(p[1][2]).toBeCloseTo(6, 1)
    })
  }
})

// Handles and grab distances are screen sizes, whatever the stroke's own transform scales it by.
test.describe('Width tool: a scaled stroke', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
    })
    // on the page the line runs (100,400) → (500,400), 10 wide
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <g transform="scale(10)"><path id="big" d="M10,40 L50,40" stroke="#000000" stroke-width="1" fill="none"/></g>
      </g>
    </svg>`)
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('big')], true)
      window.svgEditor.commands.run('tool_width')
    })
  })

  test('the diamonds are the size they are on any stroke and are grabbed only where they are', async ({ page }) => {
    const move = (x, y) => page.evaluate(([px, py]) => window.svgEditor.automation.pointer([{ kind: 'move', x: px, y: py }]), [x, y])
    const hint = () => page.evaluate(() => window.svgEditor.svgCanvas.getCursorHint())
    await move(145, 400) // 45 px from the end diamond
    expect(await hint()).toBe('add')
    await move(300, 418) // beyond the edge by more than the reach
    expect(await hint()).toBe('add')
    await move(300, 440)
    expect(await hint()).toBeNull()
    await move(100, 400)
    expect(await hint()).toBe('grab')
    expect((await page.locator('#toolOverlay path').first().boundingBox()).width).toBeLessThan(20) // 10 and its outline; ten times that before
  })
})

test('a mirror baked into a brush turns the nib the other way, its variation included', async ({ page }) => {
  await visitAndApproveStorage(page)
  const nib = await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    const el = c.addSVGElementsFromJson({
      element: 'path',
      attr: {
        id: 'brushed',
        d: 'M0,0 L100,0 L100,6 Z',
        fill: '#000000',
        'se:taper-d': 'M0,0 L100,0',
        'se:taper-style': '6|#000000',
        'se:nib': 'kind=calligraphic;size=6;angle=30;roundness=20;taperStart=0;taperEnd=0;sizeVar=fixed:0;angleVar=random:40;roundVar=fixed:0'
      }
    })
    const m = c.getSvgRoot().createSVGMatrix()
    m.a = -1
    c.remapElement(el, {}, m)
    return el.getAttribute('se:nib')
  })
  expect(nib).toContain('angle=150')
  expect(nib).toContain('angleVar=random:-40')
})
