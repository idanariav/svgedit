import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource } from './helpers.js'

// Brush, panning and the eyedropper run on svgCanvas.registerTool (tool-registry.js).

const DOC = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer">
    <title>Layer 1</title>
    <rect id="a" x="50" y="50" width="60" height="60" fill="#00aa00"/>
  </g>
</svg>`

test.describe('registered tools', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(async (doc) => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
      await window.svgEditor.loadFromString(doc)
    }, DOC)
  })

  const paths = (page) => page.evaluate(() => document.querySelectorAll('#svgcontent g.layer > path').length)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())

  for (const zoom of [100, 200]) {
    test(`a brush stroke is one undo step and lands under the pointer at ${zoom}% zoom`, async ({ page }) => {
      await page.evaluate((z) => window.svgEditor.bottomPanel.changeZoom(z), zoom)
      await page.evaluate(() => window.svgEditor.commands.run('tool_brush'))
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('brush')
      await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 300, y: 200, to: { x: 400, y: 280 }, steps: 8 }]))
      expect(await paths(page)).toBe(1)
      expect(await undoSize(page)).toBe(1)
      const box = await page.evaluate(() => {
        const b = document.querySelector('#svgcontent g.layer > path').getBBox()
        return { x: b.x, y: b.y, r: b.x + b.width, b: b.y + b.height }
      })
      expect(box.x).toBeLessThan(310)
      expect(box.r).toBeGreaterThan(390)
      expect(box.b).toBeGreaterThan(270)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select') // back to select
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect(await paths(page)).toBe(0)
    })
  }

  test('Escape in the middle of a brush stroke leaves nothing behind', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_brush'))
    await page.evaluate(() => window.svgEditor.automation.pointer([
      { kind: 'down', x: 300, y: 200 }, { kind: 'move', x: 340, y: 230 }
    ]))
    // the stroke being drawn is a preview overlay: the drawing gets it when the gesture ends
    expect(await paths(page)).toBe(0)
    expect(await page.evaluate(() => document.querySelectorAll('#toolOverlay path').length)).toBe(1)
    await page.evaluate(() => window.svgEditor.automation.key('escape'))
    expect(await paths(page)).toBe(0)
    expect(await page.evaluate(() => document.querySelectorAll('#toolOverlay path').length)).toBe(0)
    expect(await undoSize(page)).toBe(0)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.inTransaction())).toBe(false)
  })

  test('panning drags draw nothing and release panning', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('ext-panning'))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('ext-panning')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 300, y: 200, to: { x: 340, y: 230 }, steps: 4 }]))
    expect(await undoSize(page)).toBe(0)
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent g.layer > *').length)).toBe(2) // title + rect
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.inTransaction())).toBe(false)
  })

  test('the eyedropper opens its menu when a shape is clicked', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_eyedropper'))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('eyedropper')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 80, y: 80 }]))
    expect(await page.evaluate(() => document.querySelectorAll('se-eyedropper-menu').length)).toBe(1)
    expect(await undoSize(page)).toBe(0)
  })

  test('a cutter drag across a shape cuts it in one undo step', async ({ page }) => {
    const shapes = () => page.evaluate(() => document.querySelectorAll('#svgcontent g.layer > :not(title)').length)
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('a')])
      window.svgEditor.commands.run('tool_cutter')
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('cutter')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 30, y: 80, to: { x: 130, y: 80 }, steps: 6 }]))
    expect(await shapes()).toBeGreaterThan(1)
    expect(await undoSize(page)).toBe(1)
    expect(await page.evaluate(() => document.getElementById('cutter_preview_line'))).toBeNull()
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await shapes()).toBe(1)
  })

  test('Escape during a multi-point cutter line removes the preview and cuts nothing', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_cutter'))
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 30, y: 80 }, { kind: 'move', x: 90, y: 60 }]))
    expect(await page.evaluate(() => document.getElementById('cutter_preview_line') !== null)).toBe(true)
    await page.evaluate(() => window.svgEditor.automation.key('escape'))
    expect(await page.evaluate(() => document.getElementById('cutter_preview_line'))).toBeNull()
    expect(await undoSize(page)).toBe(0)
  })

  for (const zoom of [100, 200]) {
    test(`a star is sized by the drag in document units at ${zoom}% zoom, in one undo step`, async ({ page }) => {
      await page.evaluate((z) => window.svgEditor.bottomPanel.changeZoom(z), zoom)
      await page.evaluate(() => window.svgEditor.commands.run('tool_star'))
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('star')
      await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 300, y: 200, to: { x: 360, y: 200 }, steps: 6 }]))
      const star = await page.evaluate(() => {
        const el = document.querySelector('#svgcontent polygon[shape="star"]')
        return el && { r: Number(el.getAttribute('r')), cx: Number(el.getAttribute('cx')) }
      })
      expect(star.cx).toBeCloseTo(300, 0)
      expect(star.r).toBeCloseTo(40, 0) // |drag| / 1.5, whatever the zoom
      expect(await undoSize(page)).toBe(1)
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect(await page.evaluate(() => document.querySelectorAll('#svgcontent polygon').length)).toBe(0)
    })
  }

  test('a polygon click without a drag creates nothing, and Escape mid-drag rolls back', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_polygon'))
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 300, y: 200 }]))
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent polygon').length)).toBe(0)
    await page.evaluate(() => window.svgEditor.commands.run('tool_polygon'))
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'down', x: 300, y: 200 }, { kind: 'move', x: 340, y: 230 }]))
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent polygon').length)).toBe(0)
    expect(await page.evaluate(() => document.querySelectorAll('#toolOverlay polygon').length)).toBe(1) // the preview overlay
    await page.evaluate(() => window.svgEditor.automation.key('escape'))
    expect(await page.evaluate(() => document.querySelectorAll('#toolOverlay polygon').length)).toBe(0)
    expect(await undoSize(page)).toBe(0)
  })

  test('an armed library shape is placed by a drag in one undo step; a click places nothing', async ({ page }) => {
    const shapes = () => page.evaluate(() => document.querySelectorAll('#svgcontent g.layer > path').length)
    await page.evaluate(() => window.svgEditor.armShapeInsert({ draw: 'M0 0 L10 0 L10 10 L0 10 Z' }))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('shapelib')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 300, y: 200 }]))
    expect(await shapes()).toBe(0)
    await page.evaluate(() => window.svgEditor.armShapeInsert({ draw: 'M0 0 L10 0 L10 10 L0 10 Z' }))
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 300, y: 200, to: { x: 380, y: 260 }, steps: 6 }]))
    expect(await shapes()).toBe(1)
    expect(await undoSize(page)).toBe(1)
    const box = await page.evaluate(() => {
      const b = document.querySelector('#svgcontent g.layer > path').getBBox()
      return { x: b.x, y: b.y, w: b.width, h: b.height }
    })
    // the library shape's incremental scaling drifts by a pixel or two (as it always did)
    expect(Math.abs(box.x - 300)).toBeLessThan(3)
    expect(Math.abs(box.w - 80)).toBeLessThan(3)
    expect(Math.abs(box.h - 60)).toBeLessThan(3)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await shapes()).toBe(0)
  })

  test('curvature: clicks build a path, Escape finishes it open as one undo step, nothing is left over', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_curvature'))
    await page.evaluate(() => window.svgEditor.automation.pointer([
      { kind: 'click', x: 300, y: 300 }, { kind: 'click', x: 380, y: 250 }, { kind: 'click', x: 460, y: 300 }
    ]))
    expect(await undoSize(page)).toBe(0) // the session is scaffolding until it is finished
    expect(await page.evaluate(() => document.querySelectorAll('#curvature_preview').length)).toBe(1)
    await page.evaluate(() => window.svgEditor.automation.key('escape'))
    expect(await page.evaluate(() => document.querySelectorAll('#curvature_preview').length)).toBe(0)
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent g.layer circle').length)).toBe(0)
    expect(await paths(page)).toBe(1)
    expect(await undoSize(page)).toBe(1)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select')
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await paths(page)).toBe(0)
  })

  test('curvature: clicking the first anchor again closes the path in one undo step', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_curvature'))
    await page.evaluate(() => window.svgEditor.automation.pointer([
      { kind: 'click', x: 300, y: 300 }, { kind: 'click', x: 380, y: 250 }, { kind: 'click', x: 460, y: 300 }, { kind: 'click', x: 300, y: 300 }
    ]))
    expect(await paths(page)).toBe(1)
    expect(await undoSize(page)).toBe(1)
    expect(await page.evaluate(() => document.querySelector('#svgcontent g.layer > path').getAttribute('d'))).toMatch(/z\s*$/i)
  })

  test('shape builder: one drag across the regions merges them in one undo step; Escape leaves cleanly', async ({ page }) => {
    const count = () => page.evaluate(() => document.querySelectorAll('#svgcontent g.layer > :not(title)').length)
    await page.evaluate(async () => {
      await window.svgEditor.loadFromString(`<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
        <rect id="a" x="50" y="50" width="80" height="80" fill="#00aa00"/><rect id="b" x="100" y="50" width="80" height="80" fill="#0000aa"/></g></svg>`)
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('a'), document.getElementById('b')])
      window.svgEditor.commands.run('tool_shape_builder')
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('shapebuilder')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 60, y: 90, to: { x: 170, y: 90 }, steps: 12 }]))
    expect(await count()).toBe(1)
    expect(await undoSize(page)).toBe(1)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select')
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await count()).toBe(2)

    // Escape: the session ends and the overlay is gone
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('a'), document.getElementById('b')])
      window.svgEditor.commands.run('tool_shape_builder')
    })
    await page.evaluate(() => window.svgEditor.automation.key('escape'))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select')
    expect(await page.evaluate(() => document.getElementById('shape_builder_hint')?.classList.contains('visible') ?? false)).toBe(false)
  })
})

test.describe('A shape tool: a click is not a drawing', () => {
  const steps = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const state = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    return {
      mode: c.getMode(),
      selected: c.getSelectedElements().filter(Boolean).map((el) => el.id),
      shapes: [...c.getSvgContent().querySelectorAll('g.layer > *:not(title), g#grp > *')].map((el) => el.id)
    }
  })
  /** Press at document point `at`, move by `by` screen px, release: real mouse events, hit-tested by the browser. */
  const press = async (page, at, by = [0, 0]) => {
    const from = await page.evaluate(([x, y]) => {
      const root = document.querySelector('#svgroot').getBoundingClientRect()
      const content = document.querySelector('#svgcontent')
      const zoom = window.svgEditor.svgCanvas.getZoom()
      return { x: root.left + Number(content.getAttribute('x')) + x * zoom, y: root.top + Number(content.getAttribute('y')) + y * zoom }
    }, at)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + by[0], from.y + by[1], { steps: 2 })
    await page.mouse.up()
  }
  const arm = (page, mode) => page.evaluate((mode) => window.svgEditor.svgCanvas.setMode(mode), mode)
  const select = (page, id) => page.evaluate((id) => { const c = window.svgEditor.svgCanvas; c.selectOnly([c.getElement(id)]) }, id)
  const ALL = ['a', 'b', 'grp']

  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <rect id="a" x="50" y="50" width="100" height="100" fill="#f00"/>
        <rect id="b" x="250" y="50" width="100" height="100" fill="#00f"/>
        <g id="grp"><rect id="c1" x="50" y="250" width="60" height="60"/><rect id="c2" x="150" y="250" width="60" height="60"/></g>
      </g></svg>`)
  })

  for (const mode of ['rect', 'square', 'ellipse', 'circle', 'line', 'frame', 'fhrect', 'fhellipse']) {
    test(`${mode}: a click on an object selects it, not what was selected before, and records nothing`, async ({ page }) => {
      await select(page, 'b')
      await arm(page, mode)
      const before = await steps(page)
      await press(page, [70, 80], [2, 2]) // a shaky click: under DRAG_PX
      const now = await state(page)
      expect(now.shapes).toEqual(expect.arrayContaining(ALL))
      expect(now.shapes).toHaveLength(ALL.length + 2)
      expect(now).toMatchObject({ mode: 'select', selected: ['a'] })
      expect(await steps(page)).toBe(before)
    })
  }

  test('a click on empty canvas leaves the tool armed and draws nothing', async ({ page }) => {
    await arm(page, 'rect')
    const before = await steps(page)
    await press(page, [500, 400], [3, 0])
    expect(await state(page)).toMatchObject({ mode: 'rect', selected: [] })
    expect(await steps(page)).toBe(before)
  })

  test('a click on a group or a text selects the whole object; on a locked one it leaves the tool armed', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.getElement('b').setAttributeNS('http://svg-edit.googlecode.com', 'se:locked', 'true'))
    await arm(page, 'rect')
    await press(page, [300, 100])
    expect(await state(page)).toMatchObject({ mode: 'rect', selected: [] })
    await press(page, [70, 270])
    expect(await state(page)).toMatchObject({ mode: 'select', selected: ['grp'] })
  })

  test('with grid snapping on, a shaky click across a grid line is still a click', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: true, snappingStep: 10 }))
    await arm(page, 'rect')
    const before = await steps(page)
    await press(page, [404, 404], [2, 2])
    expect((await state(page)).shapes).toHaveLength(ALL.length + 2)
    expect(await steps(page)).toBe(before)
  })

  test('a drag that comes back to where it began draws nothing and picks nothing', async ({ page }) => {
    await arm(page, 'rect')
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'down', x: 70, y: 80 }, { kind: 'move', x: 120, y: 130 }, { kind: 'move', x: 70, y: 80 }, { kind: 'up', x: 70, y: 80 }]))
    expect(await state(page)).toMatchObject({ mode: 'rect', selected: [] })
  })

  test('a click inside an entered group selects the object in it, not the group being edited', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext(document.getElementById('grp')))
    await arm(page, 'rect')
    await press(page, [70, 270])
    expect(await state(page)).toMatchObject({ mode: 'select', selected: ['c1'] })
  })

  for (const mode of ['rect', 'ellipse', 'frame']) {
    test(`${mode}: a drag with no height draws nothing (it would be an invisible object)`, async ({ page }) => {
      await arm(page, mode)
      const before = await steps(page)
      await press(page, [400, 400], [60, 0])
      expect((await state(page)).shapes).toHaveLength(ALL.length + 2)
      expect(await steps(page)).toBe(before)
    })
  }

  test('zoomed in, a drag smaller than one document unit is still drawn', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.bottomPanel.changeZoom(1600))
    await arm(page, 'rect')
    const before = await steps(page)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 20, y: 20, to: { x: 20.5, y: 20.5 }, space: 'doc' }]))
    expect(await steps(page)).toBe(before + 1)
    const width = await page.evaluate(() => Number(window.svgEditor.svgCanvas.getSelectedElements()[0].getAttribute('width')))
    expect(width).toBeGreaterThan(0)
    expect(width).toBeLessThan(1)
  })
})
