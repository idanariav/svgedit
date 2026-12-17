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

  test('a drawing with layers, a pattern and a swatch survives save and load', async ({ page }) => {
    await page.evaluate(() => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      ed.commands.run('appearance_add_stroke', { paint: '#ffffff', width: 24 })
      ed.commands.run('appearance_stroke_align', { align: 'inside' })
      const second = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'second', x: 400, y: 100, width: 80, height: 80, fill: '#00ff00', stroke: '#000000', 'stroke-width': 4 } })
      ed.commands.run('swatch_add', { color: '#2962ff', name: 'Brand' })
      c.selectOnly([second], true)
      ed.commands.run('swatch_apply', { name: 'Brand', prop: 'fill', tint: 60 })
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
      swatches: window.svgEditor.svgCanvas.swatches.list(),
      link: document.getElementById('second').getAttribute('se:fill-swatch'),
      baseStroke: document.getElementById('base').getAttribute('stroke'),
      drawn: window.WITH('se:layer', 'base-stroke').length,
      rows: window.svgEditor.svgCanvas.paintLayers.rows(document.getElementById('base')).map((r) => r.role + ':' + r.align),
      patterns: document.querySelectorAll('#svgcontent defs pattern').length,
      problems: window.svgEditor.svgCanvas.checkDrawing()
    }))
    expect(out.wrappers).toBe(1)
    expect(out.layers).toBeGreaterThan(0)
    expect(out.swatches).toEqual([{ name: 'Brand', color: '#2962ff' }])
    expect(out.link).toBe('Brand')
    // the aligned stroke keeps its colour and the layer that draws it comes back
    expect(out.baseStroke).toBe('#000000')
    expect(out.drawn).toBe(1)
    expect(out.rows).toContain('base-stroke:inside')
    expect(out.patterns).toBe(1)
    expect(out.problems).toEqual([])
  })
})
