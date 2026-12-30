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

  test('Shift+D on a shape: a drawn rect lands inside, clipped to it, under its outline; Escape ends it', async ({ page }) => {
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
    expect((await page.evaluate(state)).mode).toBe('select') // the drawn rect hands back to Select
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

  // The pen's rubber band and grips are an overlay in document units; what it draws is in the art group's space. A base that sits
  // in a moved, turned group (or was moved itself, then wrapped again) put the overlay off the pointer by that group's transform.
  test('the pen inside a turned, moved base: its rubber band, grips and handles sit under the pointer', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setZoom(1.5)
      window.svgEditor.updateCanvas()
      const g = c.addSVGElementsFromJson({ element: 'g', attr: { id: 'holder', transform: 'translate(60 30) rotate(20) scale(1.2)' } })
      const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'base', x: 40, y: 40, width: 200, height: 160, fill: '#ffcc00', stroke: '#000000' } })
      g.append(el)
      c.undoMgr.snapshots.baseline()
      c.selectOnly([el], true)
      window.svgEditor.commands.run('draw_inside')
      window.svgEditor.commands.run('tool_path')
    })
    /** document-unit centres of the pen's overlay: its anchor squares, the circle at a handle end and the rubber band's end */
    const overlay = () => page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const centre = (el) => {
        const r = el.getBoundingClientRect()
        const p = c.frames.docPoint(r.left + r.width / 2, r.top + r.height / 2)
        return [+p.x.toFixed(1), +p.y.toFixed(1)]
      }
      const root = document.getElementById('toolOverlay')
      const all = [...root.querySelectorAll('rect, circle, path')]
      const band = all.find((el) => el.tagName === 'path' && el.getAttribute('fill') === 'none' && el.getAttribute('id') !== 'pen_preview')
      const bandEnd = band && band.getPointAtLength(band.getTotalLength())
      const m = band && band.getScreenCTM()
      let rubber = null
      if (bandEnd) {
        const q = new DOMPoint(bandEnd.x, bandEnd.y).matrixTransform(m)
        const p = c.frames.docPoint(q.x, q.y)
        rubber = [+p.x.toFixed(1), +p.y.toFixed(1)]
      }
      return {
        grips: all.filter((el) => el.tagName === 'rect').map(centre),
        rubber,
        handles: all.filter((el) => el.tagName === 'circle').map(centre)
      }
    })
    const near = (got, want) => {
      expect(got).not.toBeNull()
      expect(Math.abs(got[0] - want[0])).toBeLessThan(1.5)
      expect(Math.abs(got[1] - want[1])).toBeLessThan(1.5)
    }
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 150, y: 140 }, { kind: 'move', x: 220, y: 170 }]))
    let o = await overlay()
    near(o.grips[0], [150, 140])
    near(o.rubber, [220, 170])
    // a second point dragged out: a curve, its handle under the pointer
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 250, y: 140, to: { x: 280, y: 120 } }]))
    o = await overlay()
    near(o.grips[1], [250, 140])
    // the pointer end of the smooth anchor's handle pair is under the pointer, the other mirrors it
    near(o.handles.find((h) => Math.abs(h[0] - 280) < 1.5) ?? null, [280, 120])
    near(o.handles.find((h) => Math.abs(h[0] - 220) < 1.5) ?? null, [220, 160])
    // closed on the first point: the path lands where it was drawn
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 150, y: 140 }]))
    const drawn = await page.evaluate(() => {
      const p = window.svgEditor.svgCanvas.getSelectedElements()[0]
      const toDoc = document.getElementById('svgcontent').querySelector('g').getCTM().inverse().multiply(p.getCTM())
      const seg = p.pathSegList.getItem(0)
      const q = new DOMPoint(seg.x, seg.y).matrixTransform(toDoc)
      return { inArt: p.parentElement.hasAttribute('se:draw-inside-art'), first: [q.x, q.y] }
    })
    expect(drawn.inArt).toBe(true)
    near(drawn.first, [150, 140])
  })

  // The tool overlay is in document units too: a tool's preview of what it adds (star, brush) is drawn through the entered
  // group's transform, a reading (measure) is taken in document units, the Curvature rubber band follows its anchors.
  for (const tool of ['tool_star', 'tool_brush', 'tool_measure', 'tool_curvature']) {
    test(`${tool} inside a moved, turned base: its preview is under the pointer`, async ({ page }) => {
      const box = await page.evaluate(async (tool) => {
        const c = window.svgEditor.svgCanvas
        const g = c.addSVGElementsFromJson({ element: 'g', attr: { id: 'holder', transform: 'translate(80 50) rotate(15)' } })
        const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'base', x: 40, y: 40, width: 300, height: 260, fill: '#ffcc00', stroke: '#000000' } })
        g.append(el)
        c.undoMgr.snapshots.baseline()
        c.selectOnly([el], true)
        window.svgEditor.commands.run('draw_inside')
        window.svgEditor.commands.run(tool)
        const A = window.svgEditor.automation
        if (tool === 'tool_curvature') A.pointer([{ kind: 'click', x: 150, y: 140 }, { kind: 'move', x: 250, y: 200 }])
        else {
          A.pointer([{ kind: 'down', x: 150, y: 140 }])
          for (let i = 1; i <= 5; i++) A.pointer([{ kind: 'move', x: 150 + 20 * i, y: 140 + 12 * i }])
        }
        const preview = tool === 'tool_curvature'
          ? document.getElementById('curvature_band')
          : tool === 'tool_measure' ? document.querySelector('#toolOverlay > line') : document.querySelector('#toolOverlay > g > *')
        const toDoc = document.getElementById('svgcontent').querySelector('g').getScreenCTM().inverse().multiply(preview.getScreenCTM())
        // the outline itself, sampled (a turned box's corners would overshoot it)
        const len = preview.getTotalLength()
        const corners = Array.from({ length: 201 }, (_, i) => preview.getPointAtLength((len * i) / 200).matrixTransform(toDoc))
        if (tool === 'tool_curvature') A.pointer([{ kind: 'dblclick', x: 250, y: 200 }])
        else A.pointer([{ kind: 'up', x: 250, y: 200 }])
        return { reach: Math.max(...corners.map((p) => Math.hypot(p.x - 150, p.y - 140))), x0: Math.min(...corners.map((p) => p.x)), y0: Math.min(...corners.map((p) => p.y)), x1: Math.max(...corners.map((p) => p.x)), y1: Math.max(...corners.map((p) => p.y)) }
      }, tool)
      if (tool === 'tool_star') {
        // drawn from its centre at the press, its points out to two thirds of the pointer's distance (ext-polystar)
        expect(Math.abs(box.reach - Math.hypot(100, 60) / 1.5)).toBeLessThan(3)
        return
      }
      // the others span the pointer's path, and no more (the brush's smoothing trails the pointer a little)
      const slack = tool === 'tool_brush' ? 10 : 4
      expect(Math.abs(box.x0 - 150)).toBeLessThan(slack)
      expect(Math.abs(box.y0 - 140)).toBeLessThan(slack)
      expect(Math.abs(box.x1 - 250)).toBeLessThan(slack)
      expect(Math.abs(box.y1 - 200)).toBeLessThan(slack)
    })
  }

  // The outline copy lies over the base's stroke and is only regenerated on commit, so whatever is shown of that stroke
  // before then has to reach the copy too.
  const outlineStroke = () => {
    const copy = [...document.querySelectorAll('#svgcontent *')].find((el) => el.hasAttribute('se:draw-inside-stroke'))
    return { copy: copy.getAttribute('stroke'), computed: getComputedStyle(copy).stroke, base: document.getElementById('base').getAttribute('stroke') }
  }

  test('a gradient drag on the base stroke is seen under the pointer and edits the gradient in place', async ({ page }) => {
    await page.evaluate(base)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient')
      g.id = 'lg'
      g.innerHTML = '<stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/>'
      c.findDefs().append(g)
      document.getElementById('base').setAttribute('stroke', 'url(#lg)')
      c.drawInside.enter(document.getElementById('base'))
      window.svgEditor.commands.run('tool_rect')
      return window.svgEditor.automation.pointer([{ kind: 'drag', x: 100, y: 80, to: { x: 160, y: 130 } }])
    })
    const snapshot = () => page.evaluate(() => ({ drawing: document.querySelector('#svgcontent').innerHTML, steps: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize() }))
    const before = await snapshot()
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('base')], true)
      window.svgEditor.commands.run('tool_gradient')
      // the end handle of the default gradient over the rect at 40,40 200x160
      return window.svgEditor.automation.pointer([{ kind: 'down', x: 240, y: 40 }, { kind: 'move', x: 200, y: 100 }])
    })
    expect(await page.evaluate(outlineStroke)).toMatchObject({ copy: 'url(#lg)', base: 'url(#lg)' })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'up', x: 200, y: 100 }]))
    expect(await page.evaluate(outlineStroke)).toMatchObject({ copy: 'url(#lg)', base: 'url(#lg)' })
    expect((await snapshot()).steps).toBe(before.steps + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect((await snapshot()).drawing).toBe(before.drawing)
  })

  test('a stroke gradient being dragged out on the base is seen on the outline over it', async ({ page }) => {
    await page.evaluate(base)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.drawInside.enter(document.getElementById('base'))
      window.svgEditor.commands.run('tool_rect')
      return window.svgEditor.automation.pointer([{ kind: 'drag', x: 100, y: 80, to: { x: 160, y: 130 } }])
    })
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('base')], true)
      window.svgEditor.commands.run('tool_gradient')
      window.svgEditor.commands.run('tool_set_option', { option: 'paint', value: 'stroke' })
      return window.svgEditor.automation.pointer([{ kind: 'down', x: 60, y: 100 }, { kind: 'move', x: 200, y: 100 }])
    })
    const mid = await page.evaluate(outlineStroke)
    expect(mid.base).toMatch(/^url\(#/)
    expect(mid.copy).toBe(mid.base)
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'up', x: 200, y: 100 }]))
    expect((await page.evaluate(outlineStroke)).copy).toBe(mid.base)
  })

  test('the colour picker previews the base stroke on the outline over it', async ({ page }) => {
    await page.evaluate(base)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.drawInside.enter(document.getElementById('base'))
      window.svgEditor.commands.run('tool_rect')
      return window.svgEditor.automation.pointer([{ kind: 'drag', x: 100, y: 80, to: { x: 160, y: 130 } }])
    })
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('base')], true)
      document.getElementById('stroke_color').openColorDialog()
      document.querySelector('se-color-dialog').dispatchEvent(new CustomEvent('preview', { detail: { paint: { type: 'solidColor', solidColor: '0000ff', alpha: 100 } } }))
    })
    expect((await page.evaluate(outlineStroke)).computed).toBe('rgb(0, 0, 255)')
    await page.evaluate(() => document.querySelector('se-color-dialog').dispatchEvent(new CustomEvent('cancel', { detail: {} })))
    expect((await page.evaluate(outlineStroke)).computed).toBe('rgb(0, 0, 0)')
  })
})

test.describe('Grayscale', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('the Grayscale toggle greys the selection in one undo step', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'red', x: 20, y: 20, width: 100, height: 100, fill: '#ff0000', stroke: 'none' } })
      c.undoMgr.snapshots.baseline()
      c.selectOnly([el], true)
    })
    const before = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await page.evaluate(() => {
      const f = document.getElementById('glow_grayscale')
      f.checked = true
      f.dispatchEvent(new Event('change'))
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(before + 1)
    const [px] = await page.evaluate(pixelsAt, [[70, 70]])
    // sRGB luminance of pure red: 0.2126 × 255 ≈ 54, the same in every channel
    expect(px[0]).toBe(px[1])
    expect(px[1]).toBe(px[2])
    expect(Math.abs(px[0] - 54)).toBeLessThan(3)
  })

  test('Grayscale drawing is a setting of the drawing: one step, saved, grey wherever the file is shown, colour back when off', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'red', x: 20, y: 20, width: 100, height: 100, fill: '#ff0000', stroke: 'none' } })
      c.undoMgr.snapshots.baseline()
    })
    const look = () => page.evaluate(async (at) => {
      const c = window.svgEditor.svgCanvas
      const svg = c.getSvgString()
      const img = new Image()
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      return {
        active: c.grayscaleDrawing.active(),
        canvas: getComputedStyle(document.getElementById('svgcontent')).filter,
        pressed: document.getElementById('tool_grayscale_view').hasAttribute('pressed'),
        steps: c.undoMgr.getUndoStackSize(),
        saved: [...ctx.getImageData(...at, 1, 1).data].slice(0, 3),
        svg
      }
    }, [60, 60])
    const before = await look()
    await page.evaluate(() => window.svgEditor.commands.run('tool_grayscale_view'))
    const on = await look()
    expect(on).toMatchObject({ active: true, canvas: 'grayscale(1)', pressed: true, steps: before.steps + 1 })
    // the saved file is grey in any viewer (an <img>, an embed, the PNG export): red's luminance in every channel
    expect(on.saved.every((v) => Math.abs(v - 54) < 3)).toBe(true)
    // reopened, it is still grey; turned off, the colours come back, in the canvas and the file
    await page.evaluate((svg) => window.svgEditor.loadSvgString(svg), on.svg)
    expect(await look()).toMatchObject({ active: true, canvas: 'grayscale(1)', pressed: true })
    await page.evaluate(() => window.svgEditor.commands.run('tool_grayscale_view'))
    const off = await look()
    expect(off).toMatchObject({ active: false, canvas: 'none', pressed: false, saved: [255, 0, 0] })
    expect(off.svg).not.toContain('grayscale')
    // one undo puts it back
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await look()).toMatchObject({ active: true, canvas: 'grayscale(1)', pressed: true })
  })

  test('every image export of a grayscale drawing is grey, and of a colour one in colour', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'red', x: 20, y: 20, width: 100, height: 100, fill: '#ff0000', stroke: 'none' } })
      c.undoMgr.snapshots.baseline()
    })
    const exported = () => page.evaluate(async () => {
      const out = {}
      for (const type of ['PNG', 'JPEG', 'WEBP', 'SVG']) {
        const { datauri } = await window.svgEditor.svgCanvas.rasterExport(type, 1, 'x', { avoidEvent: true })
        const img = new Image()
        img.src = datauri
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0)
        out[type] = [...ctx.getImageData(60, 60, 1, 1).data].slice(0, 3)
      }
      return out
    })
    await page.evaluate(() => window.svgEditor.commands.run('tool_grayscale_view'))
    for (const px of Object.values(await exported())) expect(px.every((v) => Math.abs(v - 54) < 3), String(px)).toBe(true)
    await page.evaluate(() => window.svgEditor.commands.run('tool_grayscale_view'))
    for (const px of Object.values(await exported())) expect(px[0] > 250 && px[1] < 5 && px[2] < 5, String(px)).toBe(true)
    // saved and reopened grey, and a file of another tool that never declared `se:`
    await page.evaluate(() => window.svgEditor.commands.run('tool_grayscale_view'))
    await page.evaluate(() => window.svgEditor.loadSvgString(window.svgEditor.svgCanvas.getSvgString()))
    for (const px of Object.values(await exported())) expect(px.every((v) => Math.abs(v - 54) < 3), String(px)).toBe(true)
    await page.evaluate(() => {
      window.svgEditor.loadSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect x="20" y="20" width="100" height="100" fill="#ff0000"/></svg>')
      window.svgEditor.commands.run('tool_grayscale_view')
    })
    for (const px of Object.values(await exported())) expect(px.every((v) => Math.abs(v - 54) < 3), String(px)).toBe(true)
  })

  test('Grayscale on the selection: every object fully grey in one step, again back to colour', async ({ page }) => {
    const state = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const a = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'a', x: 20, y: 20, width: 100, height: 100, fill: '#ff0000' } })
      const b = c.addSVGElementsFromJson({ element: 'ellipse', attr: { id: 'b', cx: 220, cy: 70, rx: 50, ry: 50, fill: '#00ff00' } })
      c.undoMgr.snapshots.baseline()
      c.selectOnly([a, b], true)
      const grey = (el) => window.svgEditor.fxFilter.readEffects(el).grayscale?.amount ?? 0
      const steps = c.undoMgr.getUndoStackSize()
      window.svgEditor.commands.run('grayscale_toggle')
      const on = { a: grey(a), b: grey(b), steps: c.undoMgr.getUndoStackSize() - steps }
      window.svgEditor.commands.run('grayscale_toggle')
      const off = { a: grey(a), b: grey(b), filter: a.getAttribute('filter') }
      return { on, off }
    })
    expect(state.on).toEqual({ a: 1, b: 1, steps: 1 })
    expect(state.off).toEqual({ a: 0, b: 0, filter: null })
  })
})

// What leaves a Draw Inside group, or moves inside it, afterwards.
test.describe('Draw Inside: afterwards', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(base)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.drawInside.enter(document.getElementById('base'))
      c.addSVGElementsFromJson({ element: 'rect', curStyles: false, attr: { id: 'shade', x: 140, y: 0, width: 300, height: 300, fill: '#0000ff', stroke: 'none' } })
      c.leaveContext()
      window.svgEditor.commands.run('tool_select')
    })
  })

  test('the art dragged by itself slides inside the shape, which goes on clipping it', async ({ page }) => {
    const steps = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await page.evaluate(() => { window.before = document.querySelector('#svgcontent').cloneNode(true) })
    await page.evaluate(async () => {
      // into the group, then the art dragged
      await window.svgEditor.automation.pointer([{ kind: 'dblclick', x: 200, y: 100 }])
      await window.svgEditor.automation.pointer([{ kind: 'drag', x: 200, y: 100, to: { x: 140, y: 130 } }])
    })
    // blue from x = 80 now, still nothing past the shape's edges
    const [slid, outsideLeft, outsideBelow] = await page.evaluate(pixelsAt, [[100, 100], [20, 100], [200, 240]])
    expect(slid).toEqual([0, 0, 255, 255])
    expect(outsideLeft[3]).toBe(0)
    expect(outsideBelow[3]).toBe(0)
    const [past] = await page.evaluate(pixelsAt, [[300, 150]])
    expect(past[3]).toBe(0)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(steps + 1)
    // released, the picture is the same
    const points = [[100, 100], [300, 150], [200, 240]]
    const shown = await page.evaluate(pixelsAt, points)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.leaveContext()
      c.selectOnly([document.getElementById('base').parentElement], true)
      window.svgEditor.commands.run('tool_ungroup')
    })
    expect((await page.evaluate(pixelsAt, points)).map((p) => p[2])).toEqual(shown.map((p) => p[2]))
    await page.evaluate(() => { const u = window.svgEditor.svgCanvas.undoMgr; u.undo(); u.undo() })
    // attribute order aside (an attribute taken off and put back lands last)
    expect(await page.evaluate(() => document.querySelector('#svgcontent').isEqualNode(window.before))).toBe(true)
  })

  for (const [what, run] of [
    ['deleted', () => window.svgEditor.commands.run('tool_delete')],
    ['sent to another layer', () => { const c = window.svgEditor.svgCanvas; c.createLayer('two'); c.setCurrentLayer('Layer 1'); c.selectOnly([document.getElementById('base')], true); c.moveSelectedToLayer('two') }]
  ]) {
    test(`the base ${what}: what is left is a plain clipped group`, async ({ page }) => {
      await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('base')], true))
      await page.evaluate(run)
      const left = await page.evaluate(() => ({
        parts: document.querySelector('#svgcontent').innerHTML.match(/se:draw-inside(-art)?=/g),
        clipped: document.getElementById('shade').parentElement.hasAttribute('clip-path')
      }))
      expect(left).toEqual({ parts: null, clipped: true })
    })
  }
})

test.describe('Draw Inside: an undone visit', () => {
  test('art drawn, undone, then Escape: redo still brings the art back', async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(base)
    await page.keyboard.press('Shift+D')
    await page.evaluate(async () => {
      window.svgEditor.commands.run('tool_rect')
      await window.svgEditor.automation.pointer([{ kind: 'drag', x: 100, y: 80, to: { x: 160, y: 130 } }])
      window.svgEditor.svgCanvas.undoMgr.undo()
    })
    await page.evaluate(() => window.svgEditor.svgCanvas.drawInside.exit())
    await page.waitForTimeout(50)
    expect((await page.evaluate(state)).redo).toBe(1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect(await page.evaluate(() => document.querySelectorAll('[clip-path] > rect').length)).toBe(1)
  })
})
