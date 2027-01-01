import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Pen is a registered tool over a pure draft (core/pen-tool.ts, core/pen-draft.ts): this is its behaviour in the real
// editor. The geometry of each gesture has its own unit tests (tests/unit/pen-draft.test.js); what is checked here is the
// wiring: keys, modifiers, the preview, selection, undo and the autosave.
test.describe('Pen tool', () => {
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
        <path id="a" d="M100,300 L300,300" fill="none" stroke="#ff0000" stroke-width="4"/>
      </g>
    </svg>`)
  })

  const pointer = (page, specs) => page.evaluate((s) => window.svgEditor.automation.pointer(s), specs)
  const click = (page, x, y, mods) => pointer(page, [{ kind: 'click', x, y, mods }])
  const pen = (page) => page.evaluate(() => window.svgEditor.commands.run('tool_path'))
  const key = (page, combo) => page.evaluate((c) => window.svgEditor.automation.key(c), combo)
  const keyEvent = (page, type, code) => page.evaluate(([t, c]) => document.body.dispatchEvent(new KeyboardEvent(t, { code: c, key: c === 'Space' ? ' ' : c, bubbles: true, cancelable: true })), [type, code])
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const mode = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getMode())
  const newPaths = (page) => page.locator('#svgcontent g.layer > path:not(#a)')
  const dOf = (locator) => locator.first().getAttribute('d')
  /** Press, drag and release, in document units; `mods` are held for the whole drag. */
  const drag = (page, from, to, mods) => pointer(page, [{ kind: 'drag', x: from[0], y: from[1], to: { x: to[0], y: to[1] }, mods }])

  test('Enter ends the path open: one path, one undo step, selected, back to Select', async ({ page }) => {
    const before = await undoSize(page)
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await click(page, 200, 200)
    expect(await undoSize(page)).toBe(before) // nothing is recorded until the path is finished
    await key(page, 'enter')
    await expect(newPaths(page)).toHaveCount(1)
    expect(await dOf(newPaths(page))).toBe('M100,100 L200,100 L200,200')
    expect(await undoSize(page)).toBe(before + 1)
    expect(await mode(page)).toBe('select')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).length)).toBe(1)
    await expect(page.locator('#pen_preview')).toHaveCount(0)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await expect(newPaths(page)).toHaveCount(0)
  })

  test('Escape ends the path open and leaves the Pen', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await key(page, 'escape')
    await expect(newPaths(page)).toHaveCount(1)
    expect(await dOf(newPaths(page))).toBe('M100,100 L200,100')
    expect(await mode(page)).toBe('select')
    await expect(page.locator('#pen_preview')).toHaveCount(0)
  })

  test('a double-click ends the path at that point', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await pointer(page, [{ kind: 'dblclick', x: 200, y: 200 }])
    await expect(newPaths(page)).toHaveCount(1)
    expect(await dOf(newPaths(page))).toBe('M100,100 L200,100 L200,200')
  })

  test('a path of one anchor is nothing: Enter drops it', async ({ page }) => {
    const before = await undoSize(page)
    await pen(page)
    await click(page, 100, 100)
    await key(page, 'enter')
    await expect(newPaths(page)).toHaveCount(0)
    expect(await undoSize(page)).toBe(before)
  })

  test('press-drag places a smooth anchor: the outgoing handle follows the pointer, the incoming one mirrors it', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await drag(page, [200, 100], [240, 140])
    await click(page, 300, 100)
    await key(page, 'enter')
    expect(await dOf(newPaths(page))).toBe('M100,100 C100,100 160,60 200,100 C240,140 300,100 300,100')
  })

  test('a click that jitters inside the drag threshold is still a corner', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await pointer(page, [{ kind: 'down', x: 200, y: 100 }, { kind: 'move', x: 201, y: 101 }, { kind: 'up', x: 200, y: 100 }])
    await click(page, 300, 100)
    await key(page, 'enter')
    expect(await dOf(newPaths(page))).toBe('M100,100 L200,100 L300,100')
  })

  test('pressing the first anchor closes the path as a corner; one undo step', async ({ page }) => {
    const before = await undoSize(page)
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await click(page, 200, 200)
    await click(page, 100, 100)
    await expect(newPaths(page)).toHaveCount(1)
    expect(await dOf(newPaths(page))).toBe('M100,100 L200,100 L200,200 L100,100 Z')
    expect(await undoSize(page)).toBe(before + 1)
    expect(await mode(page)).toBe('select')
  })

  test('dragging from the first anchor shapes the closing curve: its incoming handle mirrors the pointer', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await click(page, 200, 200)
    await drag(page, [100, 100], [60, 100])
    expect(await dOf(newPaths(page))).toBe('M100,100 L200,100 L200,200 C200,200 140,100 100,100 Z')
  })

  test('a click on the last anchor retracts its handle; the next segment leaves it as a corner', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await drag(page, [200, 100], [240, 140]) // a smooth anchor
    await click(page, 200, 100) // press the last anchor: its outgoing handle goes
    await expect(page.locator('#pen_preview')).toHaveCount(1) // the path goes on
    await click(page, 300, 100)
    await key(page, 'enter')
    expect(await dOf(newPaths(page))).toBe('M100,100 C100,100 160,60 200,100 L300,100')
  })

  test('a click on a last anchor with no handle ends the path there', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await click(page, 200, 100)
    await expect(newPaths(page)).toHaveCount(1)
    expect(await dOf(newPaths(page))).toBe('M100,100 L200,100')
  })

  test('a drag from the last anchor pulls a new outgoing handle out of it', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await drag(page, [200, 100], [240, 140])
    await drag(page, [200, 100], [220, 100]) // retract, then pull out along x
    await click(page, 300, 100)
    await key(page, 'enter')
    expect(await dOf(newPaths(page))).toBe('M100,100 C100,100 160,60 200,100 C220,100 300,100 300,100')
  })

  test('Alt on a handle end moves that handle alone', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await drag(page, [200, 100], [240, 140]) // out (240,140), in (160,60)
    await drag(page, [160, 60], [150, 40], { alt: true })
    await click(page, 300, 100)
    await key(page, 'enter')
    // the incoming handle moved; the outgoing one did not
    expect(await dOf(newPaths(page))).toBe('M100,100 C100,100 150,40 200,100 C240,140 300,100 300,100')
  })

  test('Alt on an anchor pulls symmetric handles out of it; an Alt click makes a smooth anchor a corner', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await drag(page, [200, 100], [230, 130], { alt: true }) // pull handles out of the corner
    await click(page, 300, 100)
    await key(page, 'enter')
    expect(await dOf(newPaths(page))).toBe('M100,100 C100,100 170,70 200,100 C230,130 300,100 300,100')
  })

  test('Space held during the drag moves the anchor with its handles', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await pointer(page, [{ kind: 'down', x: 200, y: 100 }, { kind: 'move', x: 240, y: 100 }])
    await keyEvent(page, 'keydown', 'Space')
    await pointer(page, [{ kind: 'move', x: 250, y: 110 }])
    await keyEvent(page, 'keyup', 'Space')
    await pointer(page, [{ kind: 'up', x: 250, y: 110 }])
    await key(page, 'enter')
    // the anchor went from (200,100) to (210,110); Space did not pan the canvas into a different mode
    expect(await dOf(newPaths(page))).toMatch(/ 210,110$|210,110 /)
    expect(await dOf(newPaths(page))).toContain('C100,100 ')
  })

  test('Shift constrains a new anchor to an angle from the last one', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 103, { shift: true })
    await key(page, 'enter')
    const d = await dOf(newPaths(page))
    expect(d).toMatch(/^M100,100 L200\.04\d*,100$/)
  })

  test('Escape mid-press takes that press back; a second Escape ends the path and leaves the Pen', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await pointer(page, [{ kind: 'down', x: 300, y: 100 }, { kind: 'move', x: 340, y: 140 }])
    await key(page, 'escape')
    expect(await mode(page)).toBe('path')
    await expect(newPaths(page)).toHaveCount(0)
    await pointer(page, [{ kind: 'up', x: 340, y: 140 }]) // the editor takes Escape for the tool only with no button down
    await key(page, 'escape')
    await expect(newPaths(page)).toHaveCount(1)
    expect(await dOf(newPaths(page))).toBe('M100,100 L200,100')
  })

  test('with a path selected, a click on its segment adds an anchor and a click on an anchor deletes it', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.querySelector('#svgcontent #a')])
    })
    await pen(page)
    const before = await undoSize(page)
    await click(page, 200, 300) // on the segment, between its two anchors
    expect(await page.locator('#svgcontent #a').getAttribute('d')).toBe('M100,300 L200,300 L300,300')
    expect(await undoSize(page)).toBe(before + 1)
    expect(await mode(page)).toBe('path') // still the Pen
    await expect(newPaths(page)).toHaveCount(0)
    await click(page, 200, 300) // on the anchor it just made
    expect(await page.locator('#svgcontent #a').getAttribute('d')).toBe('M100,300 L300,300')
    expect(await undoSize(page)).toBe(before + 2)
  })

  test('Shift on a selected path starts a new path instead of editing it', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent #a')]))
    await pen(page)
    await click(page, 200, 301, { shift: true })
    await click(page, 200, 400)
    await key(page, 'enter')
    expect(await page.locator('#svgcontent #a').getAttribute('d')).toBe('M100,300L300,300')
    await expect(newPaths(page)).toHaveCount(1)
  })

  test('a press on an end of a two-anchor path does not delete it: it starts a new path there', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent #a')]))
    await pen(page)
    await click(page, 100, 300)
    await click(page, 100, 400)
    await key(page, 'enter')
    expect(await page.locator('#svgcontent #a').getAttribute('d')).toBe('M100,300L300,300')
    expect(await dOf(newPaths(page))).toBe('M100,300 L100,400')
  })

  test('the undo step is named for what the press did: a new path, a carried-on one, a join', async ({ page }) => {
    const label = () => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getNextUndoCommandText())
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await key(page, 'enter')
    expect(await label()).toMatch(/path/i)
    await pen(page)
    await click(page, 300, 300, { shift: true }) // #a's end: carry it on
    await click(page, 400, 380)
    await key(page, 'enter')
    expect(await label()).toBe('Continue path')
  })

  test('a save mid-draw keeps the session: the saved file has no half-drawn path and the next click extends the same one', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    const saved = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    expect(saved).not.toContain('pen_preview')
    expect((saved.match(/<path/g) ?? []).length).toBe(1) // only #a
    expect(await mode(page)).toBe('path')
    await expect(page.locator('#pen_preview')).toHaveCount(1)
    await click(page, 200, 200)
    await key(page, 'enter')
    expect(await dOf(newPaths(page))).toBe('M100,100 L200,100 L200,200')
  })

  test('the preview is never part of the drawing: it is a tool overlay, outside #svgcontent', async ({ page }) => {
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    expect(await page.evaluate(() => document.getElementById('pen_preview')?.closest('#toolOverlay') !== null)).toBe(true)
    expect(await page.evaluate(() => Boolean(document.getElementById('pen_preview')?.closest('#svgcontent')))).toBe(false)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    await key(page, 'enter')
  })

  test('a locked Pen draws path after path and stays armed', async ({ page }) => {
    await pen(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setToolLocked(true))
    await click(page, 100, 100)
    await click(page, 200, 100)
    await key(page, 'enter')
    expect(await mode(page)).toBe('path')
    await click(page, 100, 200)
    await click(page, 200, 200)
    await key(page, 'enter')
    await expect(newPaths(page)).toHaveCount(2)
    expect(await mode(page)).toBe('path')
  })

  test('Add Subpath draws a new loop into the path being node-edited', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <path id="ring" d="M100,100 L300,100 L300,300 L100,300 Z" fill="#00ff00" stroke="#000000" stroke-width="2"/>
      </g></svg>`)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const ring = document.querySelector('#svgcontent #ring')
      c.selectOnly([ring])
      c.setMode('pathedit')
      c.pathActions.toEditMode(ring)
      c.pathActions.addSubPath(true)
    })
    expect(await mode(page)).toBe('path')
    await click(page, 150, 150)
    await click(page, 250, 150)
    await click(page, 250, 250)
    await click(page, 150, 150) // press the first anchor: closes the loop
    const d = await page.locator('#svgcontent #ring').getAttribute('d')
    expect((d.match(/M/g) ?? []).length).toBe(2)
    expect(d).toContain('M150,150 L250,150 L250,250 L150,150 Z')
    await expect(page.locator('#svgcontent g.layer > path')).toHaveCount(1) // no second element
    expect(await mode(page)).toBe('pathedit')
  })

  /** The path #a becomes `d` and is selected, with the Pen armed (as after "select a path, pick the Pen"). */
  const armOn = async (page, d, transform) => {
    await page.evaluate(([d, t]) => {
      const a = document.querySelector('#svgcontent #a')
      a.setAttribute('d', d)
      if (t) a.setAttribute('transform', t)
      window.svgEditor.svgCanvas.selectOnly([a])
      window.svgEditor.commands.run('tool_path')
    }, [d, transform])
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.resetUndoStack?.())
  }
  const nums = (d) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
  const aD = (page) => page.locator('#svgcontent #a').getAttribute('d')
  const ALT = { alt: true }

  test.describe('Alt on the selected path (the Anchor Point tool)', () => {
    test('dragging a handle end moves that handle alone: one undo step, the pen stays armed', async ({ page }) => {
      await armOn(page, 'M100,300 C100,200 300,200 300,300')
      const before = await undoSize(page)
      await drag(page, [100, 200], [120, 180], ALT)
      expect(nums(await aD(page))).toEqual([100, 300, 120, 180, 300, 200, 300, 300])
      expect(await undoSize(page)).toBe(before + 1)
      expect(await mode(page)).toBe('path')
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect(nums(await aD(page))).toEqual([100, 300, 100, 200, 300, 200, 300, 300])
    })

    test('dragging an anchor pulls symmetric handles out of it', async ({ page }) => {
      await armOn(page, 'M100,300 L200,300 L300,300')
      await drag(page, [200, 300], [200, 340], ALT)
      const n = nums(await aD(page))
      expect(n).toContain(340)
      expect(n).toContain(260)
    })

    test('an Alt click on a smooth anchor makes it a corner', async ({ page }) => {
      await armOn(page, 'M100,300 C100,200 200,200 200,300 C200,400 300,400 300,300')
      const before = await undoSize(page)
      await click(page, 200, 300, ALT)
      expect(nums(await aD(page))).toEqual([100, 300, 100, 200, 200, 300, 200, 300, 200, 300, 300, 400, 300, 300])
      expect(await undoSize(page)).toBe(before + 1)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getNextUndoCommandText())).toBe('Convert anchor')
    })

    test('an Alt click on a corner changes nothing and records nothing', async ({ page }) => {
      await armOn(page, 'M100,300 L200,300 L300,300')
      const before = await undoSize(page)
      const d = await aD(page)
      await click(page, 200, 300, ALT)
      expect(await aD(page)).toBe(d)
      expect(await undoSize(page)).toBe(before)
    })

    test('dragging a segment bends it so the spot under the pointer follows, the anchors staying put', async ({ page }) => {
      await armOn(page, 'M100,300 L300,300')
      const before = await undoSize(page)
      await drag(page, [200, 300], [200, 350], ALT)
      const n = nums(await aD(page))
      expect(n.slice(0, 2)).toEqual([100, 300])
      expect(n.slice(-2)).toEqual([300, 300])
      // the middle of the curve (t = 0.5) is 3/4 of the way from the chord to the handles' height: it moved by 50
      const [, , x1, y1, x2, y2] = n
      expect((300 + 3 * y1 + 3 * y2 + 300) / 8).toBeCloseTo(350, 3)
      expect(x1).toBeLessThan(x2)
      expect(await undoSize(page)).toBe(before + 1)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getNextUndoCommandText())).toBe('Reshape segment')
    })

    test('Escape mid-drag takes the whole edit back', async ({ page }) => {
      await armOn(page, 'M100,300 L300,300')
      const before = await undoSize(page)
      const d = await aD(page)
      await pointer(page, [{ kind: 'down', x: 200, y: 300, mods: ALT }, { kind: 'move', x: 200, y: 350, mods: ALT }])
      expect(await aD(page)).not.toBe(d)
      await key(page, 'escape')
      await pointer(page, [{ kind: 'up', x: 200, y: 350 }])
      expect(nums(await aD(page))).toEqual(nums(d))
      expect(await undoSize(page)).toBe(before)
    })

    test('on a path with a transform the grab and the result are in the path\'s own space', async ({ page }) => {
      await armOn(page, 'M0,0 C0,-100 200,-100 200,0', 'translate(100 300)')
      await drag(page, [100, 200], [120, 180], ALT) // the handle end (0,-100) is at (100,200) in the document
      expect(nums(await aD(page))).toEqual([0, 0, 20, -120, 200, -100, 200, 0])
    })

    test('the handle readout shows length and angle while a handle is pulled, and goes with the drag', async ({ page }) => {
      await pen(page)
      await click(page, 100, 100)
      await pointer(page, [{ kind: 'down', x: 200, y: 100 }, { kind: 'move', x: 230, y: 60 }])
      const text = await page.locator('#pen_handle_readout').textContent()
      expect(text).toMatch(/^50 px · 53\.1°$/)
      await pointer(page, [{ kind: 'up', x: 230, y: 60 }])
      await expect(page.locator('#pen_handle_readout')).toHaveCount(0)
    })

    test('the readout can be switched off (Preferences › Pen readout)', async ({ page }) => {
      await page.evaluate(() => { window.svgEditor.svgCanvas.getCurConfig().penReadout = false })
      await pen(page)
      await click(page, 100, 100)
      await pointer(page, [{ kind: 'down', x: 200, y: 100 }, { kind: 'move', x: 230, y: 60 }])
      await expect(page.locator('#pen_handle_readout')).toHaveCount(0)
      expect(await page.locator('#toolOverlay line').count()).toBeGreaterThan(0) // the handle itself still shows
      await pointer(page, [{ kind: 'up', x: 230, y: 60 }])
    })

    test('the Preferences dialog carries the readout switch', async ({ page }) => {
      await page.evaluate(() => window.svgEditor.commands.run('tool_editor_prefs'))
      const box = page.locator('#se-edit-prefs').locator('#pen_readout')
      await expect(box).toBeChecked()
      await box.uncheck()
      await page.locator('#se-edit-prefs').locator('#tool_prefs_save').click()
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurConfig().penReadout)).toBe(false)
      expect(await page.evaluate(() => String(window.svgEditor.configObj.pref('pen_readout')))).toBe('false')
      await page.evaluate(() => window.svgEditor.configObj.pref('pen_readout', true, true))
    })

    test('a click shows no readout (nothing was pulled)', async ({ page }) => {
      await pen(page)
      await click(page, 100, 100)
      await pointer(page, [{ kind: 'down', x: 200, y: 100 }, { kind: 'move', x: 201, y: 100 }])
      await expect(page.locator('#pen_handle_readout')).toHaveCount(0)
      await pointer(page, [{ kind: 'up', x: 201, y: 100 }])
    })

    test('Alt drag on a segment of the path being drawn bends it', async ({ page }) => {
      await pen(page)
      await click(page, 100, 100)
      await click(page, 300, 100)
      await drag(page, [200, 100], [200, 160], ALT)
      await key(page, 'enter')
      const n = nums(await dOf(newPaths(page)))
      expect(n.slice(0, 2)).toEqual([100, 100])
      expect(n.slice(-2)).toEqual([300, 100])
      expect((100 + 3 * n[3] + 3 * n[5] + 100) / 8).toBeCloseTo(160, 3)
    })

    test('the cursor says "reshape" over a segment and "convert" over a handle while Alt is held, and the nodes show', async ({ page }) => {
      const hint = () => page.evaluate(() => window.svgEditor.svgCanvas.getCursorHint())
      await armOn(page, 'M100,300 C100,200 300,200 300,300')
      await pointer(page, [{ kind: 'move', x: 100, y: 200, mods: ALT }])
      expect(await hint()).toBe('convert')
      await pointer(page, [{ kind: 'move', x: 200, y: 225, mods: ALT }])
      expect(await hint()).toBe('reshape')
      expect(await page.locator('#toolOverlay rect').count()).toBeGreaterThan(1)
    })
  })

  test.describe('the auto add / delete preference', () => {
    test('off: a click on the selected path starts a new path instead of adding an anchor', async ({ page }) => {
      await page.evaluate(() => { window.svgEditor.svgCanvas.getCurConfig().penAutoEdit = false })
      await armOn(page, 'M100,300 L300,300')
      await click(page, 200, 300)
      await click(page, 200, 400)
      await key(page, 'enter')
      expect(nums(await aD(page))).toEqual([100, 300, 300, 300])
      await expect(newPaths(page)).toHaveCount(1)
    })

    test('off: no add / delete cursor over the selected path, but Alt still edits it', async ({ page }) => {
      await page.evaluate(() => { window.svgEditor.svgCanvas.getCurConfig().penAutoEdit = false })
      await armOn(page, 'M100,300 L200,300 L300,300')
      await pointer(page, [{ kind: 'move', x: 150, y: 300 }])
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCursorHint())).toBeNull()
      await drag(page, [200, 300], [200, 340], ALT)
      expect(nums(await aD(page))).toContain(340)
    })

    test('the Preferences dialog carries the switch: saving it off turns the Pen click edits off and the pref is stored', async ({ page }) => {
      await page.evaluate(() => window.svgEditor.commands.run('tool_editor_prefs'))
      const box = page.locator('#se-edit-prefs').locator('#pen_auto_edit')
      await expect(box).toBeChecked()
      await box.uncheck()
      await page.locator('#se-edit-prefs').locator('#tool_prefs_save').click()
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurConfig().penAutoEdit)).toBe(false)
      expect(await page.evaluate(() => String(window.svgEditor.configObj.pref('pen_auto_edit')))).toBe('false')
      await page.evaluate(() => window.svgEditor.configObj.pref('pen_auto_edit', true, true)) // leave the stored pref as found
    })
  })

  test('the cursor says what a press does: close over the first anchor, the add and delete cursors over a selected path', async ({ page }) => {
    const hint = () => page.evaluate(() => window.svgEditor.svgCanvas.getCursorHint())
    await pen(page)
    await click(page, 100, 100)
    await click(page, 200, 100)
    await pointer(page, [{ kind: 'move', x: 101, y: 101 }])
    expect(await hint()).toBe('close')
    await pointer(page, [{ kind: 'move', x: 199, y: 101 }])
    expect(await hint()).toBe('convert')
    await pointer(page, [{ kind: 'move', x: 150, y: 250 }])
    expect(await hint()).toBeNull()
    await key(page, 'enter')
    await page.evaluate(() => {
      const a = document.querySelector('#svgcontent #a')
      a.setAttribute('d', 'M100,300 L200,300 L300,300') // three anchors: one can go
      window.svgEditor.svgCanvas.selectOnly([a])
      window.svgEditor.commands.run('tool_path')
    })
    await pointer(page, [{ kind: 'move', x: 150, y: 300 }])
    expect(await hint()).toBe('add')
    await pointer(page, [{ kind: 'move', x: 200, y: 301 }])
    expect(await hint()).toBe('delete')
  })
})

for (const smart of [true, false]) {
  test(`Shift turns the Pen's preview line as the click places the anchor, smart snapping ${smart ? 'on' : 'off'}`, async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((smart) => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = smart
      window.svgEditor.svgCanvas.setMode('path')
    }, smart)
    const at = (x, y) => page.evaluate(([x, y]) => {
      const root = document.querySelector('#svgroot').getBoundingClientRect()
      const content = document.querySelector('#svgcontent')
      const zoom = window.svgEditor.svgCanvas.getZoom()
      return [root.left + Number(content.getAttribute('x')) + x * zoom, root.top + Number(content.getAttribute('y')) + y * zoom]
    }, [x, y])
    // how steep the rubber band is, in degrees
    const slope = () => page.evaluate(() => {
      const d = [...document.querySelectorAll('#svgroot path[stroke-width]')].map((p) => p.getAttribute('d')).find((d) => /^M100,100 L/.test(d))
      const [x, y] = d.split('L')[1].split(',').map(Number)
      return Math.round(Math.atan2(y - 100, x - 100) * 180 / Math.PI)
    })
    await page.mouse.click(...await at(100, 100))
    await page.mouse.move(...await at(300, 130), { steps: 4 })
    expect(await slope()).toBe(9)
    await page.keyboard.down('Shift') // the pointer at rest
    expect(await slope()).toBe(15)
    await page.keyboard.up('Shift')
    expect(await slope()).toBe(9)
    await page.keyboard.down('Shift')
    await page.mouse.down()
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await page.keyboard.press('Enter')
    const [x, y] = (await page.locator('#svgcontent path').getAttribute('d')).split('L')[1].trim().split(/[ ,]+/).map(Number)
    expect(Math.round(Math.atan2(y - 100, x - 100) * 180 / Math.PI)).toBe(15)
  })
}
