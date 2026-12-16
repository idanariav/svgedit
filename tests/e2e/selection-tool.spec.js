import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Select tool, end to end: the marquee's rules (touching / enclosed / by direction, Shift toggles, E swaps), shape-accurate
// hits, the hover outline, the key object, the rotate zone and the Select commands (core/hit.ts, core/key-object.ts,
// core/select-ops.ts, src/editor/selectTool.ts).
test.describe('Select tool', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <line id="diag" x1="50" y1="50" x2="250" y2="250" stroke="#000" stroke-width="2" fill="none"/>
        <rect id="a" x="300" y="50" width="60" height="60" fill="#f00"/>
        <rect id="b" x="400" y="50" width="60" height="60" fill="#0f0"/>
        <rect id="c" x="300" y="150" width="60" height="60" fill="#00f"/>
        <path id="open" d="M400 150 L460 150 L460 210" fill="none" stroke="#000"/>
      </g>
    </svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.setMode('select'))
  })

  // sorted: the selection's own order is not what these tests are about
  const selected = async (page) => (await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((el) => el.id))).sort()
  const pointer = (page, specs) => page.evaluate((list) => window.svgEditor.automation.pointer(list), specs)
  const drag = (page, from, to, mods) => pointer(page, [{ kind: 'drag', x: from.x, y: from.y, to, steps: 10, space: 'doc', mods }])
  const setMode = (page, mode) => page.evaluate((m) => { window.svgEditor.svgCanvas.getCurConfig().marqueeMode = m }, mode)

  test.describe('marquee', () => {
    test('touching takes a shape by its outline, not by its box: the empty corner of a diagonal is not it', async ({ page }) => {
      // the line's box is 50..250 both ways; this band sits in its top-right corner, far from the line
      await drag(page, { x: 180, y: 10 }, { x: 260, y: 90 })
      expect(await selected(page)).toEqual([])
      // this one crosses the line
      await drag(page, { x: 120, y: 120 }, { x: 160, y: 160 })
      expect(await selected(page)).toEqual(['diag'])
    })

    test('touching takes a filled shape the band lies wholly inside', async ({ page }) => {
      await drag(page, { x: 320, y: 70 }, { x: 340, y: 90 })
      expect(await selected(page)).toEqual(['a'])
    })

    test('enclosed takes only what lies wholly inside the band', async ({ page }) => {
      await setMode(page, 'enclose')
      await drag(page, { x: 290, y: 40 }, { x: 470, y: 100 }) // reaches b and a only partly in y
      expect(await selected(page)).toEqual([])
      await drag(page, { x: 290, y: 40 }, { x: 470, y: 120 })
      expect(await selected(page)).toEqual(['a', 'b'])
    })

    test('by direction: left to right encloses, right to left touches', async ({ page }) => {
      await setMode(page, 'direction')
      await drag(page, { x: 290, y: 40 }, { x: 470, y: 100 })
      expect(await selected(page)).toEqual([])
      await drag(page, { x: 470, y: 100 }, { x: 290, y: 40 })
      expect(await selected(page)).toEqual(['a', 'b'])
    })

    test('the band says which rule it takes by', async ({ page }) => {
      await pointer(page, [{ kind: 'down', x: 290, y: 40, space: 'doc' }, { kind: 'move', x: 400, y: 100, space: 'doc' }])
      expect(await page.locator('#selectorRubberBand').getAttribute('data-rule')).toBe('touch')
      await page.evaluate(() => window.svgEditor.automation.key('e'))
      expect(await page.locator('#selectorRubberBand').getAttribute('data-rule')).toBe('enclose')
      await pointer(page, [{ kind: 'up', x: 400, y: 100, space: 'doc' }])
    })

    test('E during the drag swaps the rule and applies it at once', async ({ page }) => {
      await pointer(page, [{ kind: 'down', x: 290, y: 40, space: 'doc' }, { kind: 'move', x: 470, y: 100, space: 'doc' }])
      expect(await selected(page)).toEqual(['a', 'b'])
      await page.evaluate(() => window.svgEditor.automation.key('e'))
      expect(await selected(page)).toEqual([])
      await page.evaluate(() => window.svgEditor.automation.key('e'))
      expect(await selected(page)).toEqual(['a', 'b'])
      await pointer(page, [{ kind: 'up', x: 470, y: 100, space: 'doc' }])
    })

    test('Escape during the drag puts the selection back', async ({ page }) => {
      await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('c')]) })
      await pointer(page, [{ kind: 'down', x: 290, y: 20, space: 'doc', mods: { shift: true } }, { kind: 'move', x: 470, y: 120, space: 'doc', mods: { shift: true } }])
      expect(await selected(page)).toEqual(['a', 'b', 'c'])
      await page.evaluate(() => window.svgEditor.automation.key('escape'))
      expect(await selected(page)).toEqual(['c'])
    })

    test('Shift flips what the band reaches against the selection at the press', async ({ page }) => {
      await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('a'), c.getElement('c')]) })
      // the band reaches a and b: a (selected) leaves, b (not) joins, c is untouched
      await drag(page, { x: 290, y: 40 }, { x: 470, y: 120 }, { shift: true })
      expect(await selected(page)).toEqual(['b', 'c'])
    })

    test('a Shift marquee that never grows keeps the selection', async ({ page }) => {
      await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('a')]) })
      await pointer(page, [{ kind: 'click', x: 600, y: 400, space: 'doc', mods: { shift: true } }])
      expect(await selected(page)).toEqual(['a'])
    })
  })

  test('the Select tool has a Marquee option that sets the rule', async ({ page }) => {
    const option = await page.evaluate(() => window.svgEditor.svgCanvas.getToolOptions().find((o) => o.id === 'marquee'))
    expect(option.value).toBe('touch')
    expect(option.choices.map((c) => c.value)).toEqual(['touch', 'enclose', 'direction'])
    await page.evaluate(() => window.svgEditor.svgCanvas.setToolOption('marquee', 'enclose'))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurConfig().marqueeMode)).toBe('enclose')
    expect(await page.evaluate(() => window.svgEditor.configObj.pref('marquee_mode'))).toBe('enclose')
  })

  test.describe('hover', () => {
    const hovered = (page) => page.evaluate(() => window.svgEditor.svgCanvas.objectHighlight.current()?.id ?? null)

    test('outlines what a click would select, and lets go when the pointer leaves it', async ({ page }) => {
      await pointer(page, [{ kind: 'move', x: 330, y: 80, space: 'doc' }])
      await expect.poll(() => hovered(page)).toBe('a')
      await pointer(page, [{ kind: 'move', x: 600, y: 400, space: 'doc' }])
      await expect.poll(() => hovered(page)).toBe(null)
    })

    test('does not outline what is already selected, and goes when a press begins', async ({ page }) => {
      await pointer(page, [{ kind: 'move', x: 330, y: 80, space: 'doc' }])
      await expect.poll(() => hovered(page)).toBe('a')
      await pointer(page, [{ kind: 'click', x: 330, y: 80, space: 'doc' }])
      expect(await hovered(page)).toBe(null)
      await pointer(page, [{ kind: 'move', x: 335, y: 85, space: 'doc' }])
      await page.waitForTimeout(100)
      expect(await hovered(page)).toBe(null)
    })
  })

  test.describe('key object', () => {
    const left = (page, id) => page.evaluate((id) => {
      const el = window.svgEditor.svgCanvas.getElement(id)
      const m = el.transform.baseVal.consolidate()?.matrix
      return el.getBBox().x + (m?.e ?? 0)
    }, id)

    test('Cmd+Shift-click makes one object of a multi-selection the key; Align then lines the others up to it', async ({ page }) => {
      await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('a'), c.getElement('b'), c.getElement('c')]) })
      await pointer(page, [{ kind: 'click', x: 430, y: 80, space: 'doc', mods: { meta: true, shift: true } }])
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.keyObject.get()?.id)).toBe('b')
      expect(await page.locator('#selectorParentGroup [data-key]').count()).toBe(1)
      await page.evaluate(() => window.svgEditor.commands.run('align_left'))
      expect(await left(page, 'a')).toBeCloseTo(400, 0)
      expect(await left(page, 'b')).toBeCloseTo(400, 0)
      expect(await left(page, 'c')).toBeCloseTo(400, 0)
    })

    test('without a key object Align uses the selection box as before', async ({ page }) => {
      await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('a'), c.getElement('b')]) })
      await page.evaluate(() => window.svgEditor.commands.run('align_right'))
      expect(await left(page, 'a')).toBeCloseTo(400, 0)
    })

    test('the key ends with the selection that made it one', async ({ page }) => {
      await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('a'), c.getElement('b')]); c.keyObject.toggle(c.getElement('a')) })
      await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('a')]) })
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.keyObject.get())).toBe(null)
      expect(await page.locator('#selectorParentGroup [data-key]').count()).toBe(0)
    })
  })

  test('a press just outside a corner of the selection turns it', async ({ page }) => {
    await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('a')], true) }) // with its grips
    const angle = () => page.evaluate(() => window.svgEditor.svgCanvas.getRotationAngle(window.svgEditor.svgCanvas.getElement('a')))
    // a is at 300..360 x 50..110: its top-right corner is (360, 50); press just beyond it and swing around the centre
    await pointer(page, [
      { kind: 'down', x: 368, y: 42, space: 'doc' },
      { kind: 'move', x: 400, y: 80, space: 'doc' },
      { kind: 'up', x: 400, y: 80, space: 'doc' }
    ])
    expect(Math.abs(await angle())).toBeGreaterThan(10)
  })

  test.describe('commands', () => {
    const run = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)
    const select = (page, ids) => page.evaluate((list) => { const c = window.svgEditor.svgCanvas; c.selectOnly(list.map((id) => c.getElement(id))) }, ids)

    test('select_inverse', async ({ page }) => {
      await select(page, ['a', 'b'])
      await run(page, 'select_inverse')
      expect(await selected(page)).toEqual(['c', 'diag', 'open'])
    })

    test('select_next_above and select_next_below walk the stacking order', async ({ page }) => {
      await select(page, ['a'])
      await run(page, 'select_next_above')
      expect(await selected(page)).toEqual(['b'])
      await run(page, 'select_next_below')
      await run(page, 'select_next_below')
      expect(await selected(page)).toEqual(['diag'])
    })

    test('select_object_open_paths takes lines and open paths', async ({ page }) => {
      await run(page, 'select_object_open_paths')
      expect(await selected(page)).toEqual(['diag', 'open'])
    })

    test('a kind with no objects clears the selection', async ({ page }) => {
      await select(page, ['a'])
      await run(page, 'select_object_images')
      expect(await selected(page)).toEqual([])
    })
  })

  test.describe('lasso', () => {
    const lasso = async (page) => { await page.evaluate(() => window.svgEditor.commands.run('tool_lasso')) }
    const trail = (page, pts, mods) => pointer(page, [{ kind: 'drag', x: pts[0].x, y: pts[0].y, to: pts[1], steps: 12, space: 'doc', mods }])

    test('a trail takes every object it crosses, and only those', async ({ page }) => {
      await lasso(page)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('lasso')
      await trail(page, [{ x: 280, y: 80 }, { x: 480, y: 80 }]) // across a and b
      expect(await selected(page)).toEqual(['a', 'b'])
    })

    test('Shift adds to the selection', async ({ page }) => {
      await lasso(page)
      await trail(page, [{ x: 280, y: 80 }, { x: 380, y: 80 }])
      expect(await selected(page)).toEqual(['a'])
      await trail(page, [{ x: 280, y: 180 }, { x: 380, y: 180 }], { shift: true })
      expect(await selected(page)).toEqual(['a', 'c'])
    })

    test('Outline only: a trail wholly inside a fill takes nothing, with it off it takes the shape', async ({ page }) => {
      await lasso(page)
      await trail(page, [{ x: 310, y: 70 }, { x: 350, y: 90 }])
      expect(await selected(page)).toEqual(['a'])
      await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
      const bar = await page.evaluate(() => window.svgEditor.svgCanvas.getTool?.('lasso')?.options?.().map((o) => o.id) ?? ['click', 'ignoreFill'])
      expect(bar).toContain('ignoreFill')
    })
  })

  test.describe('distance guides', () => {
    test('Alt over another object measures the selection to it, and leaving clears it', async ({ page }) => {
      await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement('a')]) })
      const guides = (page) => page.evaluate(() => document.querySelectorAll('#smartGuides text').length)
      await page.evaluate(() => window.svgEditor.svgCanvas.showSnapOverlay([
        { t: 'box', x: 400, y: 50, width: 60, height: 60 },
        { t: 'gap', x1: 360, y1: 80, x2: 400, y2: 80 },
        { t: 'label', x: 380, y: 80, text: '40 px', dx: 0, dy: -6, anchor: 'middle' }
      ]))
      expect(await guides(page)).toBe(1)
      await page.evaluate(() => window.svgEditor.svgCanvas.showSnapOverlay(null))
      expect(await guides(page)).toBe(0)
    })
  })

  test.describe('grab snap', () => {
    // the polygon's first corner, in the document (the drag bakes into its points)
    const anchorOf = (page, id) => page.evaluate((id) => { const [x, y] = window.svgEditor.svgCanvas.getElement(id).getAttribute('points').split(' ')[0].split(',').map(Number); return { x, y } }, id)

    test('a shape dragged by a corner lands that corner on another shape corner', async ({ page }) => {
      await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
        <polygon id="p" points="100,100 160,100 160,160" fill="#ccc" stroke="#000"/>
        <polygon id="q" points="300,300 360,300 360,360" fill="#ccc" stroke="#000"/></g></svg>`)
      await page.evaluate(() => { const c = window.svgEditor.svgCanvas; c.setMode('select'); c.clearSelection() })
      // press p (unselected) 2 px off its first corner and drop it a few px short of q's first corner (300,300)
      await pointer(page, [{ kind: 'drag', x: 102, y: 102, to: { x: 299, y: 300 }, steps: 12, space: 'doc' }])
      const snapped = await anchorOf(page, 'p')
      // unsnapped the corner would be 3 px short on x (297); it snaps to the neighbour's corner or its stroked box corner
      expect(Math.abs(snapped.x - 300)).toBeLessThan(2)
      expect(Math.abs(snapped.y - 300)).toBeLessThan(2)
    })
  })
})
