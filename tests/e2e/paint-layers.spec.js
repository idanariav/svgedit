/* global WITH */
import { test, expect } from './fixtures.js'
import fs from 'node:fs'
import path from 'node:path'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Paint layers (core/paint-layers.ts): more than one fill or stroke, a stroke aligned inside or outside, a stroke's own blend mode,
// a live Outline Stroke. The structure is generated; what the user gets is checked in pixels, as any viewer draws the saved SVG.

/** In the page: a red rect with a 12-wide black stroke, selected. The shape's edges are x=100..300, y=100..200. */
const shape = () => {
  const c = window.svgEditor.svgCanvas
  const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'base', x: 100, y: 100, width: 200, height: 100, fill: '#ff0000', stroke: '#000000', 'stroke-width': 12 } })
  c.undoMgr.snapshots.baseline()
  c.selectOnly([el], true)
}

/** In the page: the RGBA at each point of the drawing rendered through an `<img>` (as the PNG export and any viewer draw it). */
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

const steps = () => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize()
const isBlack = (p) => p[0] < 40 && p[1] < 40 && p[2] < 40 && p[3] > 200
const isRed = (p) => p[0] > 200 && p[1] < 40 && p[2] < 40 && p[3] > 200
const isWhite = (p) => p[0] > 215 && p[1] > 215 && p[2] > 215 && p[3] > 200
const isEmpty = (p) => p[3] < 20

// the left edge, mid-height: 6 px of the stroke are outside x=100, 6 px inside
const LEFT = { out: [97, 150], in: [103, 150], deep: [120, 150], far: [90, 150] }

test.describe('Paint layers', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    // in the page: WITH(name, value?) lists the drawing's elements with a `se:` attribute (CSS attribute selectors do not see namespaced ones)
    await page.evaluate(() => {
      window.WITH = (name, value) => Array.from(document.getElementById('svgcontent').querySelectorAll('*'))
        .filter((e) => e.hasAttribute(name) && (value === undefined || e.getAttribute(name) === value))
    })
    await page.evaluate(shape)
  })

  test('a centred stroke is the baseline: half of it outside the shape', async ({ page }) => {
    const [out, inn, deep] = await page.evaluate(pixelsAt, [LEFT.out, LEFT.in, LEFT.deep])
    expect(isBlack(out)).toBe(true)
    expect(isBlack(inn)).toBe(true)
    expect(isRed(deep)).toBe(true)
  })

  test('Align stroke inside keeps the stroke in the shape, at its full width, over the fill', async ({ page }) => {
    const before = await page.evaluate(steps)
    await page.evaluate(() => window.svgEditor.commands.run('appearance_stroke_align', { align: 'inside' }))
    expect(await page.evaluate(steps)).toBe(before + 1)
    const [out, inn, deep, far] = await page.evaluate(pixelsAt, [LEFT.out, LEFT.in, LEFT.deep, LEFT.far])
    expect(isEmpty(out)).toBe(true)
    expect(isEmpty(far)).toBe(true)
    expect(isBlack(inn)).toBe(true)
    expect(isRed(deep)).toBe(true)
    // 12 px wide, inside: still black 11 px in, red at 14
    const [near, past] = await page.evaluate(pixelsAt, [[111, 150], [115, 150]])
    expect(isBlack(near)).toBe(true)
    expect(isRed(past)).toBe(true)
  })

  test('Align stroke outside leaves the fill whole and puts the stroke around the shape', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('appearance_stroke_align', { align: 'outside' }))
    const [out, farOut, inn, deep] = await page.evaluate(pixelsAt, [[95, 150], [86, 150], [101, 150], [120, 150]])
    expect(isBlack(out)).toBe(true)
    expect(isEmpty(farOut)).toBe(true)
    expect(isRed(inn)).toBe(true) // the fill reaches the edge
    expect(isRed(deep)).toBe(true)
  })

  test('the wrapper is the selection, the panel shows the rows, and the paint tray still edits the shape', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('appearance_add_stroke', { paint: '#ffffff', width: 30 }))
    const info = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const sel = c.getSelectedElements()[0]
      return {
        wrapper: sel.hasAttribute('se:layers'),
        kids: Array.from(sel.children).map((k) => k.getAttribute('se:layer') ?? 'base'),
        rows: Array.from(document.querySelectorAll('#appearance_rows .appearance_row')).length,
        panel: document.getElementById('appearance_panel').style.display
      }
    })
    expect(info.wrapper).toBe(true)
    expect(info.kids).toEqual(['stroke', 'base'])
    expect(info.rows).toBe(3) // the stroke layer, the shape's stroke, the shape's fill
    expect(info.panel).toBe('')
    await page.evaluate(() => window.svgEditor.svgCanvas.setColor('fill', '#00ff00'))
    const colors = await page.evaluate(() => ({
      base: document.getElementById('base').getAttribute('fill'),
      layer: WITH('se:layer', 'stroke')[0].getAttribute('fill')
    }))
    expect(colors).toEqual({ base: '#00ff00', layer: 'none' })
  })

  test('a white stroke under the shape makes a halo; the shape stays on top of it', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('appearance_add_stroke', { paint: '#ffffff', width: 30 }))
    const [halo, edge, deep, far] = await page.evaluate(pixelsAt, [[88, 150], [97, 150], [120, 150], [60, 150]])
    expect(isWhite(halo)).toBe(true)
    expect(isBlack(edge)).toBe(true) // the shape's own stroke is over the halo
    expect(isRed(deep)).toBe(true)
    expect(isEmpty(far)).toBe(true)
  })

  test('layers follow the shape when it moves, and the whole object is one undo step each', async ({ page }) => {
    const before = await page.evaluate(steps)
    await page.evaluate(() => window.svgEditor.commands.run('appearance_add_stroke', { paint: '#ffffff', width: 30 }))
    expect(await page.evaluate(steps)).toBe(before + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements(50, 0, true))
    const [oldHalo, newHalo, newEdge] = await page.evaluate(pixelsAt, [[88, 150], [138, 150], [147, 150]])
    expect(isEmpty(oldHalo)).toBe(true)
    expect(isWhite(newHalo)).toBe(true)
    expect(isBlack(newEdge)).toBe(true)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    const [back] = await page.evaluate(pixelsAt, [[88, 150]])
    expect(isWhite(back)).toBe(true)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => WITH('se:layers').length === 0)).toBe(true)
    expect(await page.evaluate(() => document.getElementById('base').parentElement.classList.contains('layer'))).toBe(true)
  })

  test('Outline stroke turns the stroke into a filled outline that follows the shape', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('appearance_outline_stroke'))
    const info = await page.evaluate(() => ({
      stroke: document.getElementById('base').getAttribute('stroke'),
      outline: WITH('se:layer', 'outline')[0].getAttribute('fill'),
      d: WITH('se:layer', 'outline')[0].getAttribute('d')
    }))
    expect(info.stroke).toBe('none')
    expect(info.outline).toBe('#000000')
    expect(info.d.length).toBeGreaterThan(20)
    const [edge, deep] = await page.evaluate(pixelsAt, [[97, 150], [120, 150]])
    expect(isBlack(edge)).toBe(true)
    expect(isRed(deep)).toBe(true)
    await page.evaluate(() => window.svgEditor.commands.run('appearance_layer_set', {
      id: WITH('se:layer', 'outline')[0].id, width: 40
    }))
    const [wide] = await page.evaluate(pixelsAt, [[85, 150]])
    expect(isBlack(wide)).toBe(true)
  })

  test('a blend mode on the stroke alone leaves the fill normal', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('appearance_stroke_blend', { mode: 'multiply' }))
    const info = await page.evaluate(() => ({
      layer: WITH('se:layer', 'base-stroke')[0]?.getAttribute('style'),
      base: document.getElementById('base').getAttribute('style')
    }))
    expect(info.layer).toBe('mix-blend-mode: multiply')
    expect(info.base).toBe('stroke: none')
  })

  test('release leaves plain shapes that draw the same picture', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('appearance_stroke_align', { align: 'inside' }))
    const [a1] = await page.evaluate(pixelsAt, [[103, 150]])
    await page.evaluate(() => window.svgEditor.commands.run('appearance_release'))
    expect(await page.evaluate(() => WITH('se:layers').length + WITH('se:layer').length)).toBe(0)
    const [a2, out] = await page.evaluate(pixelsAt, [[103, 150], [97, 150]])
    expect(a2).toEqual(a1)
    expect(isEmpty(out)).toBe(true)
  })

  test('alignment is refused on an open path, and a group is not a base', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'path', attr: { id: 'open', d: 'M 10 10 L 90 90', fill: 'none', stroke: '#000', 'stroke-width': 4 } })
      c.selectOnly([el], true)
    })
    const can = await page.evaluate(() => window.svgEditor.commands.list().find((x) => x.id === 'appearance_stroke_align').enabled)
    expect(can).toBe(false)
  })
  test('cloning an object with layers clones the layers, each wrapper keeping a clip of its own', async ({ page }) => {
    await page.evaluate(() => {
      window.svgEditor.commands.run('appearance_add_stroke', { paint: '#ffffff', width: 20, align: 'outside' })
      window.svgEditor.commands.run('tool_clone')
    })
    const info = await page.evaluate(() => {
      const wrappers = WITH('se:layers')
      const clipIds = WITH('se:layer', 'stroke').map((l) => l.getAttribute('clip-path'))
      const clips = Array.from(document.querySelectorAll('clipPath')).map((c) => c.id)
      return { wrappers: wrappers.length, clipIds, clips, selected: window.svgEditor.svgCanvas.getSelectedElements()[0]?.hasAttribute('se:layers') }
    })
    expect(info.wrappers).toBe(2)
    expect(new Set(info.clipIds).size).toBe(2)
    for (const ref of info.clipIds) expect(info.clips).toContain(ref.replace(/^url\(#|\)$/g, ''))
    expect(info.selected).toBe(true)
  })

  test('a press on a generated layer selects the object', async ({ page }) => {
    await page.evaluate(() => {
      window.svgEditor.commands.run('appearance_add_stroke', { paint: '#ffffff', width: 40 })
      window.svgEditor.svgCanvas.clearSelection()
    })
    // the halo reaches 14 px past the shape's left edge (x=100); the shape itself is not under the pointer there
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 88, y: 150 }]))
    const sel = await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.hasAttribute('se:layers')))
    expect(sel).toEqual([true])
  })

  test('a graphic style keeps the paint stack and stamps it on another shape in one undo step', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      ed.commands.run('appearance_add_stroke', { paint: '#ffffff', width: 30 })
      ed.commands.run('appearance_stroke_align', { align: 'inside' })
      const spec = c.paintLayers.capture()
      const other = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'other', x: 400, y: 100, width: 60, height: 60, fill: '#00ff00', stroke: '#000000', 'stroke-width': 4 } })
      c.selectOnly([other], true)
      const before = c.undoMgr.getUndoStackSize()
      const ok = c.paintLayers.applyAppearance(spec)
      const rows = c.paintLayers.rows().map((r) => r.role + ':' + r.kind)
      const sizeAfter = c.undoMgr.getUndoStackSize() - before
      c.undoMgr.undo()
      return { spec, ok, rows, sizeAfter, wrappedAfterUndo: !!c.paintLayers.wrapperOf(document.getElementById('other')) }
    })
    expect(out.spec.layers).toHaveLength(1)
    expect(out.spec.layers[0]).toMatchObject({ kind: 'stroke', paint: '#ffffff', place: 'under' })
    expect(out.spec.base.align).toBe('inside')
    expect(out.ok).toBe(true)
    expect(out.rows).toEqual(expect.arrayContaining(['base-fill:fill', 'base-stroke:stroke']))
    expect(out.rows.filter((r) => r.startsWith('layer')).length).toBe(1)
    expect(out.sizeAfter).toBe(1)
    expect(out.wrappedAfterUndo).toBe(false)
  })

  test('a drawing with layers, a pattern and a palette link survives save and load', async ({ page }) => {
    await page.evaluate(() => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      ed.commands.run('appearance_add_stroke', { paint: '#ffffff', width: 24 })
      ed.commands.run('appearance_stroke_align', { align: 'inside' })
      const second = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'second', x: 400, y: 100, width: 80, height: 80, fill: '#00ff00', stroke: '#000000', 'stroke-width': 4 } })
      c.selectOnly([second], true)
      ed.commands.run('swatch_apply', { slot: 'p14', prop: 'fill' })
      const pat = document.createElementNS('http://www.w3.org/2000/svg', 'pattern')
      pat.setAttribute('se:pattern-params', JSON.stringify({ kind: 'dots', fg: '#ff0000', bg: '#ffffff', size: 10, thickness: 4, angle: 0 }))
      c.setPaint('stroke', { type: 'pattern', pattern: pat })
    })
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    if (process.env.WRITE_FIXTURES) fs.writeFileSync(path.join(process.cwd(), 'tests/e2e/fixtures/roundtrip/paint-layers.svg'), svg)
    await setSvgSource(page, svg)
    const out = await page.evaluate(() => ({
      wrappers: window.WITH('se:layers').length,
      layers: window.WITH('se:layer').length,
      link: document.getElementById('second').getAttribute('se:fill-swatch'),
      baseStroke: document.getElementById('base').getAttribute('stroke'),
      drawn: window.WITH('se:layer', 'base-stroke').length,
      rows: window.svgEditor.svgCanvas.paintLayers.rows(document.getElementById('base')).map((r) => r.role + ':' + r.align),
      patterns: document.querySelectorAll('#svgcontent defs pattern').length,
      problems: window.svgEditor.svgCanvas.checkDrawing()
    }))
    expect(out.wrappers).toBe(1)
    expect(out.layers).toBeGreaterThan(0)
    expect(out.link).toBe('p14')
    // the aligned stroke keeps its colour and the layer that draws it comes back
    expect(out.baseStroke).toBe('#000000')
    expect(out.drawn).toBe(1)
    expect(out.rows).toContain('base-stroke:inside')
    expect(out.patterns).toBe(1)
    expect(out.problems).toEqual([])
  })

  // the walkers that write paint attributes themselves reach the generated layers: the regeneration must agree with them
  test('Recolor changes the layers and the shape together, and they stay changed', async ({ page }) => {
    const before = await page.evaluate(() => {
      const ed = window.svgEditor
      ed.svgCanvas.setColor('stroke', '#800000') // Recolor keeps black by default
      ed.commands.run('appearance_add_stroke', { paint: '#00ff00', width: 30 })
      ed.commands.run('appearance_stroke_align', { align: 'inside' })
      const n = ed.svgCanvas.undoMgr.getUndoStackSize()
      ed.commands.run('tool_recolor')
      const root = document.getElementById('se-recolor-dialog').shadowRoot
      const rows = [...root.querySelectorAll('.rc_row')]
      const to = { '#00ff00': '#0000ff', '#800000': '#ff00ff' }
      for (const row of rows) {
        const from = row.querySelector('.rc_swatch').title.split(' ')[0]
        if (!to[from]) continue
        const input = row.querySelector('.rc_to')
        input.value = to[from]
        input.dispatchEvent(new Event('input'))
      }
      root.getElementById('rc_ok').click()
      return n
    })
    const paints = () => page.evaluate(() => ({
      under: WITH('se:layer', 'stroke')[0].getAttribute('stroke'),
      base: document.getElementById('base').getAttribute('stroke'),
      drawn: WITH('se:layer', 'base-stroke')[0].getAttribute('stroke')
    }))
    expect(await paints()).toEqual({ under: '#0000ff', base: '#ff00ff', drawn: '#ff00ff' })
    expect(await page.evaluate(steps)).toBe(before + 1)
    // a later change of the shape regenerates the layers
    await page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements(10, 0, true))
    expect(await paints()).toEqual({ under: '#0000ff', base: '#ff00ff', drawn: '#ff00ff' })
  })

  test('Color Shift turns the layers and the shape together, and Reset puts both back', async ({ page }) => {
    await page.evaluate(() => {
      window.svgEditor.commands.run('appearance_add_fill', { paint: '#ff0000' })
      window.svgEditor.commands.run('appearance_stroke_align', { align: 'inside' })
    })
    const fills = () => page.evaluate(() => [document.getElementById('base').getAttribute('fill'), WITH('se:layer', 'fill')[0].getAttribute('fill')])
    const shift = (h) => page.evaluate((v) => {
      const input = document.getElementById('color_shift_h')
      input.value = v
      input.dispatchEvent(new Event('change'))
    }, h)
    await shift(120)
    expect(await fills()).toEqual(['#00ff00', '#00ff00'])
    await page.evaluate(() => window.svgEditor.svgCanvas.moveSelectedElements(10, 0, true))
    expect(await fills()).toEqual(['#00ff00', '#00ff00'])
    await shift(0)
    expect(await fills()).toEqual(['#ff0000', '#ff0000'])
  })

  test('Recolor on the shape alone previews the layer that draws its stroke', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      c.setColor('stroke', '#008000')
      ed.commands.run('appearance_stroke_align', { align: 'inside' })
      c.selectOnly([document.getElementById('base')], true)
      ed.commands.run('tool_recolor')
      const root = document.getElementById('se-recolor-dialog').shadowRoot
      const row = [...root.querySelectorAll('.rc_row')].find((r) => r.querySelector('.rc_swatch').title.startsWith('#008000'))
      const input = row.querySelector('.rc_to')
      input.value = '#0000ff'
      input.dispatchEvent(new Event('input'))
      const preview = WITH('se:layer', 'base-stroke')[0].getAttribute('stroke')
      root.getElementById('rc_cancel').click()
      return [preview, WITH('se:layer', 'base-stroke')[0].getAttribute('stroke'), document.getElementById('base').getAttribute('stroke')]
    })
    expect(out).toEqual(['#0000ff', '#008000', '#008000'])
  })

  // the preview is painted over the drawing, so it is read off the screen; the layer that draws an aligned or blended stroke
  // is painted too, as it only follows its shape on commit
  const onScreen = async (page, points) => {
    const clip = await page.evaluate(() => {
      document.getElementById('selectorParentGroup').setAttribute('visibility', 'hidden')
      const root = document.querySelector('#svgroot').getBoundingClientRect()
      const content = document.querySelector('#svgcontent')
      const zoom = window.svgEditor.svgCanvas.getZoom()
      return { x: root.left + Number(content.getAttribute('x')), y: root.top + Number(content.getAttribute('y')), zoom }
    })
    const shot = []
    // the popover may lie over the shape
    await page.evaluate(() => { document.querySelector('se-color-dialog')?.style.setProperty('visibility', 'hidden') })
    for (const [x, y] of points) {
      shot.push((await page.screenshot({ clip: { x: Math.round(clip.x + x * clip.zoom), y: Math.round(clip.y + y * clip.zoom), width: 1, height: 1 } })).toString('base64'))
    }
    return shot
  }
  const BLUE = { type: 'solidColor', solidColor: '0000ff', alpha: 100 }
  const emit = (page, type, paint) => page.evaluate(([t, p]) => {
    const detail = { paint: { ...p } }
    if (p.stops) {
      const grad = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient')
      grad.innerHTML = p.stops.map((c, i) => `<stop offset="${i}" stop-color="${c}"/>`).join('')
      detail.paint = { type: 'linearGradient', linearGradient: grad, alpha: 100 }
    }
    document.querySelector('se-color-dialog').dispatchEvent(new CustomEvent(t, { detail }))
  }, [type, paint])
  const PICKS = {
    'inside, the object selected': { align: 'inside' },
    'outside, the object selected': { align: 'outside' },
    'a blend mode': { blend: 'multiply' },
    'the shape selected inside its object': { align: 'inside', select: 'base' },
    'the object inside a group': { align: 'inside', select: 'group' },
    'half transparent': { align: 'inside', paint: { type: 'solidColor', solidColor: '0000ff', alpha: 50 } },
    'a gradient': { align: 'inside', paint: { stops: ['#0000ff', '#0000ff'] } }
  }
  for (const [name, { align, blend, select, paint = BLUE }] of Object.entries(PICKS)) {
    test(`the colour picker previews a stroke as OK draws it: ${name}`, async ({ page }) => {
      await page.evaluate(([align, blend, select]) => {
        const ed = window.svgEditor
        const c = ed.svgCanvas
        if (align) ed.commands.run('appearance_stroke_align', { align })
        if (blend) ed.commands.run('appearance_stroke_blend', { mode: blend })
        if (select === 'base') c.selectOnly([document.getElementById('base')], true)
        if (select === 'group') ed.commands.run('tool_group_elements')
        document.getElementById('stroke_color').openColorDialog()
      }, [align, blend, select])
      const points = [[97, 150], [103, 150], [120, 150], [200, 97], [200, 103]]
      const before = await onScreen(page, points)
      await emit(page, 'preview', paint)
      const preview = await onScreen(page, points)
      expect(preview).not.toEqual(before)
      await emit(page, 'cancel', paint)
      expect(await onScreen(page, points)).toEqual(before)

      await emit(page, 'preview', paint)
      const depth = await page.evaluate(steps)
      await emit(page, 'change', paint)
      expect(await onScreen(page, points)).toEqual(preview)
      expect(await page.evaluate(steps)).toBe(depth + 1)
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect(await onScreen(page, points)).toEqual(before)
    })
  }
})
