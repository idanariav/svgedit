import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// view_color_vision is a view only: it filters the drawing through the interaction sheet and writes nothing to the drawing.

test('the colour-vision preview changes what is shown, not what is saved', async ({ page }) => {
  await visitAndApproveStorage(page)
  const out = await page.evaluate(() => {
    const ed = window.svgEditor
    const c = ed.svgCanvas
    c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'a', x: 10, y: 10, width: 40, height: 40, fill: '#ff0000' } })
    const saved = c.getSvgString()
    const steps = c.undoMgr.getUndoStackSize()
    ed.commands.run('view_color_vision', { mode: 'deuteranopia' })
    const during = { svg: c.getSvgString(), css: c.interactionStyle.text(), steps: c.undoMgr.getUndoStackSize() }
    ed.commands.run('view_color_vision', { mode: 'off' })
    return { saved, steps, during, after: c.getSvgString(), cssAfter: c.interactionStyle.text() }
  })
  expect(out.during.css).toContain('filter: url(#se-vision-')
  expect(out.during.svg).toBe(out.saved)
  expect(out.during.steps).toBe(out.steps)
  expect(out.after).toBe(out.saved)
  expect(out.cssAfter).not.toContain('filter')
})

// The preview changes colours and nothing else. A filter measured by a layer's box drew nothing for a level line (a box
// with no height) and cut wide strokes at the box; one per layer also replaced the layer's own filter and isolated it, so a
// Multiply object covered the layers below.
test('the preview only recolours: a level line, a wide stroke, a layer filter, a blend across layers, art off the page', async ({ page }) => {
  await visitAndApproveStorage(page)
  await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
      <defs><filter id="soft"><feGaussianBlur stdDeviation="6"/></filter></defs>
      <g class="layer"><title>Line</title><line x1="20" y1="30" x2="200" y2="30" stroke="#ff0000" stroke-width="10"/></g>
      <g class="layer"><title>Wide</title><path d="M20 100 L200 104" fill="none" stroke="#ff0000" stroke-width="60"/></g>
      <g class="layer" filter="url(#soft)"><title>Soft</title><rect x="40" y="160" width="60" height="60" fill="#ff0000"/></g>
      <g class="layer"><title>Under</title><rect x="240" y="40" width="60" height="60" fill="#000000"/></g>
      <g class="layer"><title>Over</title><rect x="270" y="70" width="60" height="60" fill="#ffff00" style="mix-blend-mode:multiply"/><rect x="-60" y="300" width="40" height="40" fill="#ff0000"/></g>
    </svg>`)
    c.updateCanvas(window.svgEditor.workarea.clientWidth, window.svgEditor.workarea.clientHeight)
    window.svgEditor.workarea.scrollTo(0, 0)
  })
  await page.locator('#svgcontent').scrollIntoViewIfNeeded()
  // the level line, the wide stroke's upper and lower edges, art off the page, where Multiply lies over black, and the
  // blurred rect's soft edge just outside it
  const points = [[100, 30], [100, 76], [100, 128], [-40, 320], [285, 85], [37, 190]]
  const pixels = async () => {
    const clips = await page.evaluate((points) => {
      const root = document.querySelector('#svgroot').getBoundingClientRect()
      const content = document.querySelector('#svgcontent')
      const zoom = window.svgEditor.svgCanvas.getZoom()
      return points.map(([x, y]) => ({
        x: root.left + Number(content.getAttribute('x')) + x * zoom,
        y: root.top + Number(content.getAttribute('y')) + y * zoom,
        width: 1,
        height: 1
      }))
    }, points)
    const out = []
    for (const clip of clips) {
      const png = (await page.screenshot({ clip })).toString('base64')
      out.push(await page.evaluate(async (png) => {
        const img = new Image()
        img.src = `data:image/png;base64,${png}`
        await img.decode()
        const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')
        ctx.drawImage(img, 0, 0)
        return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)]
      }, png))
    }
    return out
  }
  const run = (mode) => page.evaluate((mode) => window.svgEditor.commands.run('view_color_vision', { mode }), mode)
  const plain = await pixels()
  await run('achromatopsia')
  const grey = await pixels()
  // the red shapes are red, then grey: never the white of the page, and never still red
  for (const i of [0, 1, 2, 3]) {
    expect(plain[i], `point ${i} as drawn`).toEqual([255, 0, 0])
    const [r, g, b] = grey[i]
    expect([g, b], `point ${i} in grey`).toEqual([r, r])
    expect(r, `point ${i} in grey`).toBeLessThan(200)
  }
  expect(plain[4]).toEqual([0, 0, 0])
  expect(grey[4], 'Multiply still blends with the layer below').toEqual([0, 0, 0])
  // the layer's own blur is still there: its soft edge is between the shape and the page
  const [r, g, b] = grey[5]
  expect([g, b]).toEqual([r, r])
  expect(r).toBeGreaterThan(150)
  expect(r).toBeLessThan(250)
  // a grayscale drawing stays grey under any preview
  await run('off')
  await page.evaluate(() => window.svgEditor.svgCanvas.grayscaleDrawing.set(true))
  await run('protanopia')
  await expect(page.locator('#svgcontent')).toHaveCSS('filter', 'grayscale(1)')
})
