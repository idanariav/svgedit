import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Brush as a live stroke (centerline + brush kept beside the outline), its kinds and variations, and the Blob Brush.
test.describe('Brush live strokes and Blob Brush', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title></g></svg>`)
  })

  const wave = (x0 = 100, y0 = 200) => Array.from({ length: 30 }, (_, i) => ({ x: x0 + i * 8, y: y0 + Math.sin(i / 4) * 30 }))
  const gesture = (page, pts) => page.evaluate((p) => window.svgEditor.automation.pointer([
    { kind: 'down', ...p[0] },
    ...p.slice(1, -1).map((q) => ({ kind: 'move', ...q })),
    { kind: 'up', ...p[p.length - 1] }
  ]), pts)
  const run = (page, id) => page.evaluate((c) => window.svgEditor.commands.run(c), id)
  const last = (page) => page.evaluate(() => {
    const el = [...document.querySelectorAll('#svgcontent path')].pop()
    return el && { d: el.getAttribute('d'), brush: el.getAttribute('se:nib'), src: el.getAttribute('se:taper-d'), fill: el.getAttribute('fill'), n: document.querySelectorAll('#svgcontent path').length }
  })

  test('a stroke keeps its centerline and brush, and re-brushes', async ({ page }) => {
    await run(page, 'tool_brush')
    await gesture(page, wave())
    const a = await last(page)
    expect(a.brush).toContain('calligraphic')
    expect(a.src).toMatch(/^M/)
    expect(a.fill).not.toBe('none')
    await page.evaluate(() => window.svgEditor.svgCanvas.setBrushSpec({ size: 30 }))
    const b = await last(page)
    expect(b.d).not.toBe(a.d)
    expect(b.brush).toContain('30')
    await run(page, 'brush_stroke_release')
    const c = await last(page)
    expect(c.brush).toBeNull()
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  for (const kind of ['scatter', 'bristle']) {
    test(`${kind} kind draws a live stroke`, async ({ page }) => {
      await page.evaluate((k) => window.svgEditor.svgCanvas.setBrushParams({ kind: k, thickness: 12 }), kind)
      await run(page, 'tool_brush')
      await gesture(page, wave())
      const a = await last(page)
      expect(a.brush).toContain(kind)
      expect(a.d.length).toBeGreaterThan(50)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    })
  }

  test('a recoloured stroke keeps its colour when released', async ({ page }) => {
    await run(page, 'tool_brush')
    await gesture(page, wave())
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setMode('select')
      c.selectOnly([[...document.querySelectorAll('#svgcontent path')].pop()], true)
      c.setColor('fill', '#ff0000')
    })
    await run(page, 'brush_stroke_release')
    expect(await page.evaluate(() => [...document.querySelectorAll('#svgcontent path')].pop().getAttribute('stroke'))).toBe('#ff0000')
  })

  test('a recoloured tapered stroke keeps its colour when re-tapered or given a width profile', async ({ page }) => {
    const fills = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'path', attr: { id: c.getNextId(), d: 'M50,300 L250,320', stroke: '#000000', 'stroke-width': 10, fill: 'none' } })
      c.selectOnly([el], true)
      c.applyTaperStroke({ start: 100, end: 0 })
      c.setColor('fill', '#00ff00')
      c.applyTaperStroke({ start: 0, end: 100 })
      const retapered = el.getAttribute('fill')
      c.applyWidthProfile([[0, 2, 2], [1, 8, 8]])
      return [retapered, el.getAttribute('fill')]
    })
    expect(fills).toEqual(['#00ff00', '#00ff00'])
  })

  test('a half-transparent stroke stays so through taper, width profile and release', async ({ page }) => {
    const seen = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'path', attr: { id: c.getNextId(), d: 'M50,300 L250,320', stroke: '#000000', 'stroke-width': 10, 'stroke-opacity': 0.3, fill: 'none' } })
      const read = () => [el.getAttribute('fill-opacity'), el.getAttribute('stroke-opacity')]
      c.selectOnly([el], true)
      const out = {}
      c.applyTaperStroke({ start: 100, end: 0 })
      out.tapered = read()
      c.applyWidthProfile([[0, 2, 2], [1, 8, 8]])
      out.widthed = read()
      c.removeTaperStroke()
      out.released = read()
      c.undoMgr.undo()
      out.undone = read()
      return out
    })
    expect(seen).toEqual({ tapered: ['0.3', null], widthed: ['0.3', null], released: [null, '0.3'], undone: ['0.3', null] })
  })

  test('Apply is refused while the art brush is picked: it cannot be put on a live stroke', async ({ page }) => {
    await run(page, 'tool_brush')
    await page.evaluate(() => window.svgEditor.svgCanvas.setBrushParams({ kind: 'scatter' }))
    await gesture(page, wave())
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setBrushParams({ kind: 'art' })
      c.setMode('select')
      c.selectOnly([[...document.querySelectorAll('#svgcontent path')].pop()], true)
    })
    await expect(run(page, 'brush_stroke_apply')).rejects.toThrow('The art brush cannot be put on a brush stroke')
    expect((await last(page)).brush).toContain('kind=scatter')
  })

  test('undo removes a stroke in one step', async ({ page }) => {
    await run(page, 'tool_brush')
    await gesture(page, wave())
    expect((await last(page)).n).toBe(1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent path').length)).toBe(0)
  })

  test('blob brush merges into an overlapping same-coloured shape', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setColor('stroke', '#ff0000')
      c.selectOnly([c.addSVGElementsFromJson({ element: 'path', attr: { id: 'blobtarget', d: 'M100,180 L200,180 L200,230 L100,230 Z', fill: '#ff0000', stroke: 'none' } })], true)
    })
    await run(page, 'tool_blobbrush')
    await gesture(page, [{ x: 180, y: 205 }, { x: 220, y: 205 }, { x: 260, y: 205 }, { x: 300, y: 205 }])
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent path').length)).toBe(1)
    await page.evaluate(() => window.svgEditor.svgCanvas.setColor('stroke', '#ff0000'))
    await run(page, 'tool_blobbrush')
    await gesture(page, [{ x: 400, y: 400 }, { x: 440, y: 400 }, { x: 480, y: 400 }])
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent path').length)).toBe(2)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })
  test('art kind draws a path and brushes it with the library art brush', async ({ page }) => {
    const id = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'path', attr: { id: 'artsrc', d: 'M0,0 L100,0 L50,40 Z', fill: '#00aa00', stroke: 'none' } })
      c.selectOnly([el], true)
      return c.makeArtBrush('art')
    })
    expect(id).toBeTruthy()
    await page.evaluate((b) => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([], true)
      c.setBrushParams({ kind: 'art', artBrush: b })
    }, id)
    await run(page, 'tool_brush')
    await gesture(page, wave(150, 300))
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent [se\\:art-brush]').length)).toBe(1)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })
})
