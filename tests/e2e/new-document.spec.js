import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, dragInDocument } from './helpers.js'

// New Document: the blank drawing is the configured size with nothing to undo, and the paint picked in the drawing before
// still paints (a gradient is a definition the new drawing does not hold).

const run = (page, id, params) => page.evaluate(([id, params]) => { window.svgEditor.commands.run(id, params) }, [id, params])
/** Run `body` in the page with the canvas as `c`. */
const content = (page, body) => page.evaluate(`((c) => { ${body} })(window.svgEditor.svgCanvas)`)
const page640 = { w: 640, h: 480, viewBox: '0 0 640 480', width: '640', undo: 0 }
const blankPage = (page) => content(page, `
  const s = c.getSvgContent()
  const { w, h } = c.getResolution()
  return { w, h, viewBox: s.getAttribute('viewBox'), width: s.getAttribute('width'), undo: c.undoMgr.getUndoStackSize() }`)

const newImage = async (page) => {
  // the confirm resolves after the click: mark the old drawing's node to wait for it to go
  await page.evaluate(() => window.svgEditor.svgCanvas.getSvgContent().append(document.createComment('before new')))
  await run(page, 'tool_clear')
  await page.getByRole('button', { name: 'Ok' }).click()
  await page.waitForFunction(() => !window.svgEditor.svgCanvas.getSvgContent().innerHTML.includes('before new'))
}

/** A shape painted with a red to blue gradient, which stays the current fill. */
const pickGradient = (page) => content(page, `
  c.transact('gradient', () => {
    const r = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'painted', x: 10, y: 10, width: 40, height: 40 } })
    const g = c.addSVGElementsFromJson({ element: 'linearGradient', attr: { id: 'picked' },
      children: [{ element: 'stop', attr: { offset: 0, 'stop-color': '#ff0000' } }, { element: 'stop', attr: { offset: 1, 'stop-color': '#0000ff' } }] })
    c.findDefs().append(g)
    c.selectOnly([r])
    c.setColor('fill', 'url(#picked)')
    c.setColor('stroke', 'url(#picked)')
  })
  c.clearSelection()`)

/** The stop colours each paint of the shapes drawn resolves to. */
const paintsOf = (page) => content(page, `
  return [...c.getSvgContent().querySelectorAll('.layer > :not(title)')].flatMap((el) => ['fill', 'stroke']
    .map((prop) => el.getAttribute(prop)).filter((v) => v && v !== 'none')
    .map((v) => { const id = /url\\(#(.+)\\)/.exec(v)?.[1]
      return id ? [...c.getSvgContent().querySelectorAll('[id="' + id + '"] > stop')].map((s) => s.getAttribute('stop-color')).join() : v }))`)

test.describe('New Document', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('gives the default page after the canvas was resized', async ({ page }) => {
    await run(page, 'canvas_set_size', { width: 1000, height: 300 })
    await newImage(page)
    expect(await blankPage(page)).toEqual(page640)
  })

  test('gives the default page after a drawing of another size was opened', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.loadSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="900"><rect width="10" height="10"/></svg>'))
    await newImage(page)
    expect(await blankPage(page)).toEqual(page640)
  })

  test('leaves nothing to undo when the canvas was zoomed in', async ({ page }) => {
    await run(page, 'zoom_in')
    await run(page, 'zoom_in')
    await newImage(page)
    expect(await blankPage(page)).toEqual(page640)
    expect(await content(page, 'return c.getZoom()')).toBe(1)
  })

  test('a gradient picked before still paints a dragged shape, in one step that undoes whole', async ({ page }) => {
    await pickGradient(page)
    await newImage(page)
    await run(page, 'tool_rect')
    await dragInDocument(page, { x: 100, y: 100 }, { x: 300, y: 250 })
    const both = ['#ff0000,#0000ff', '#ff0000,#0000ff']
    await expect.poll(() => paintsOf(page)).toEqual(both)
    await run(page, 'tool_undo')
    expect(await paintsOf(page)).toEqual([])
    await run(page, 'tool_redo')
    expect(await paintsOf(page)).toEqual(both)
    // the second shape shares the definition the first brought back
    await run(page, 'tool_rect')
    await dragInDocument(page, { x: 350, y: 100 }, { x: 450, y: 200 })
    await expect.poll(() => paintsOf(page)).toEqual([...both, ...both])
    expect(await content(page, 'return c.getSvgContent().querySelectorAll("linearGradient").length')).toBe(1)
  })

  for (const tool of ['tool_line', 'tool_fhpath', 'tool_brush', 'tool_blobbrush', 'tool_ellipse', 'tool_star', 'tool_polygon', 'tool_spiral', 'tool_arc', 'tool_rectgrid']) {
    test(`a gradient picked before still paints what ${tool} draws`, async ({ page }) => {
      await pickGradient(page)
      await newImage(page)
      await run(page, tool)
      await dragInDocument(page, { x: 100, y: 100 }, { x: 300, y: 250 })
      await expect.poll(async () => (await paintsOf(page)).length).toBeGreaterThan(0)
      for (const paint of await paintsOf(page)) expect(paint).toBe('#ff0000,#0000ff')
    })
  }

  test('a gradient picked before still paints a shape drawn with the Pen', async ({ page }) => {
    await pickGradient(page)
    await newImage(page)
    await run(page, 'tool_path')
    for (const [x, y] of [[100, 100], [300, 120], [200, 250], [100, 100]]) {
      await page.evaluate(([x, y]) => window.svgEditor.automation.pointer([{ kind: 'click', x, y, space: 'doc' }]), [x, y])
    }
    await expect.poll(() => paintsOf(page)).toEqual(['#ff0000,#0000ff', '#ff0000,#0000ff'])
  })

  test('a gradient picked before still paints a Curvature path', async ({ page }) => {
    await pickGradient(page)
    await newImage(page)
    await run(page, 'tool_curvature')
    for (const [x, y] of [[100, 100], [300, 120], [200, 250], [100, 100]]) {
      await page.evaluate(([x, y]) => window.svgEditor.automation.pointer([{ kind: 'click', x, y, space: 'doc' }]), [x, y])
    }
    await expect.poll(() => paintsOf(page)).toEqual(['#ff0000,#0000ff', '#ff0000,#0000ff'])
  })

  test('a gradient picked before paints in an opened drawing that uses its id for something else', async ({ page }) => {
    await pickGradient(page)
    await page.evaluate(() => window.svgEditor.loadSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect id="picked" width="10" height="10" fill="#00ff00"/></svg>'))
    await run(page, 'tool_rect')
    await dragInDocument(page, { x: 100, y: 100 }, { x: 300, y: 250 })
    await expect.poll(() => paintsOf(page)).toEqual(['#00ff00', '#ff0000,#0000ff', '#ff0000,#0000ff'])
  })

  test('a gradient still paints after undoing the step that made it', async ({ page }) => {
    await pickGradient(page)
    await run(page, 'tool_undo')
    expect(await content(page, 'return c.getSvgContent().querySelectorAll("linearGradient").length')).toBe(0)
    await run(page, 'tool_rect')
    await dragInDocument(page, { x: 100, y: 100 }, { x: 300, y: 250 })
    await expect.poll(() => paintsOf(page)).toEqual(['#ff0000,#0000ff', '#ff0000,#0000ff'])
  })
})
