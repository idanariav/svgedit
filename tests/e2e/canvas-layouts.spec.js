import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com" width="640" height="480">${body}</svg>`
const layer = (title, attrs, body) => `<g class="layer" ${attrs}><title>${title}</title>${body}</g>`
const RECT = '<rect id="a" x="10" y="10" width="50" height="50"/>'

/** Store `layout` as the only saved layout, on a fresh drawing with an empty history. */
const seed = (page, layout, drawing) => page.evaluate(([layout, drawing]) => {
  const c = window.svgEditor.svgCanvas
  localStorage.setItem('svg-edit-canvas-layouts', JSON.stringify([{ name: 'L', w: 300, h: 200, bg: '#ff0000', ...layout }]))
  if (drawing) c.setSvgString(drawing)
  c.undoMgr.resetUndoStack()
}, [layout, drawing])

const apply = (page) => page.evaluate(() => window.svgEditor.commands.run('canvas_apply_layout', { name: 'L' }))

/** The drawing as layers: title, layer flags and the objects in each. */
const state = (page) => page.evaluate(() => {
  const { svgCanvas: c, configObj } = window.svgEditor
  return {
    layers: [...c.getSvgContent().querySelectorAll(':scope > g.layer')].map((g) => ({
      title: g.querySelector(':scope > title').textContent,
      comment: c.getCurrentDrawing().getLayerComment(g.querySelector(':scope > title').textContent),
      objects: [...g.children].filter((el) => el.localName !== 'title').map((el) => el.localName)
    })),
    size: [c.getResolution().w, c.getResolution().h],
    bg: configObj.pref('bkgd_color'),
    bgFill: c.getElement('canvasBackground').querySelector('rect').getAttribute('fill'),
    current: c.getCurrentDrawing().getCurrentLayerName(),
    steps: c.undoMgr.getUndoStackSize()
  }
})

test.describe('canvas layouts', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('applying one is a single undo step, and undo and redo bring back all of it', async ({ page }) => {
    await seed(page, { svg: svg(layer('A', '', RECT)) })
    await page.evaluate(() => { window.svgEditor.svgCanvas.setZoom(2); window.svgEditor.updateCanvas() })
    const before = await state(page)
    await apply(page)
    const after = await state(page)
    expect(after).toMatchObject({ size: [300, 200], bg: '#ff0000', current: 'Layer 1', steps: 1 })
    expect(after.layers.at(-1)).toEqual({ title: 'Layout: L', comment: false, objects: ['rect'] })

    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await state(page)).toEqual({ ...before, steps: 0 })
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect(await state(page)).toMatchObject({ size: after.size, bg: after.bg, layers: after.layers })
  })

  test('the objects land on the layout layer while a group is entered', async ({ page }) => {
    await seed(page, { svg: svg(layer('A', '', RECT)) },
      svg(layer('Layer 1', '', '<g id="grp"><rect id="r1" width="9" height="9"/><rect id="r2" x="20" width="9" height="9"/></g>')))
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext(window.svgEditor.svgCanvas.getElement('grp')))
    await apply(page)
    expect((await state(page)).layers).toEqual([
      { title: 'Layer 1', comment: false, objects: ['g'] },
      { title: 'Layout: L', comment: false, objects: ['rect'] }
    ])
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getElement('grp').children.length)).toBe(2)
  })

  test('hidden and comment layers of the layout stay hidden and comments', async ({ page }) => {
    await seed(page, {
      svg: svg(layer('Shown', '', RECT) +
        layer('Hidden', 'display="none"', '<circle id="c" r="5"/>') +
        layer('Faded', 'opacity="0.5"', '<ellipse id="e" rx="5" ry="3"/>') +
        layer('Notes', 'se:comment="true"', '<line id="n" x2="9" y2="9" stroke="black"/>'))
    })
    await apply(page)
    expect((await state(page)).layers.slice(1)).toEqual([
      { title: 'Layout: L', comment: false, objects: ['rect', 'g', 'g'] },
      { title: 'Layout: L (notes)', comment: true, objects: ['line'] }
    ])
    const groups = await page.evaluate(() => [...window.svgEditor.svgCanvas.getSvgContent().querySelectorAll('g:not(.layer)')]
      .map((g) => [g.getAttribute('display'), g.getAttribute('opacity')]))
    expect(groups).toEqual([['none', null], [null, '0.5']])
    // the notes stay out of an export
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())).toContain('se:comment="true"')
  })

  test('references follow the new ids, and a paint that overrides its group survives', async ({ page }) => {
    await seed(page, {
      svg: svg('<defs><linearGradient id="g1"><stop offset="0" stop-color="red"/></linearGradient></defs>' +
        layer('A', '', '<g id="g" stroke="blue"><rect id="a" width="9" height="9" stroke="none" fill="url(#g1)"/></g>'))
    })
    await apply(page)
    const rect = await page.evaluate(() => {
      const content = window.svgEditor.svgCanvas.getSvgContent()
      const el = content.querySelector('g.layer rect')
      return { stroke: el.getAttribute('stroke'), fill: el.getAttribute('fill'), gradient: content.querySelector('defs linearGradient').id }
    })
    expect(rect.stroke).toBe('none')
    expect(rect.fill).toBe(`url(#${rect.gradient})`)
    expect(rect.gradient).not.toBe('g1')
  })

  test('a gradient background is saved with the layout and applied from it', async ({ page }) => {
    await page.evaluate(() => {
      const ed = window.svgEditor
      const gradient = new DOMParser().parseFromString('<linearGradient xmlns="http://www.w3.org/2000/svg"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#00ff00"/></linearGradient>', 'image/svg+xml').documentElement
      ed.setBackground('gradient', '', gradient, true)
      ed.commands.run('canvas_save_layout', { name: 'L' })
      ed.setBackground('#ffffff')
    })
    await apply(page)
    expect((await state(page)).bgFill).toMatch(/^url\(#/)
    expect(await page.evaluate(() => window.svgEditor.configObj.pref('bkgd_gradient'))).toContain('#00ff00')
  })

  test('applying again replaces the layout layer, also when it is the only layer', async ({ page }) => {
    await seed(page, { svg: svg(layer('A', '', RECT)) }, svg(layer('Layout: L', '', '<circle id="old" r="5"/>')))
    await apply(page)
    expect(await state(page)).toMatchObject({
      layers: [{ title: 'Layout: L', comment: false, objects: ['rect'] }],
      current: 'Layout: L'
    })
  })
})

// The same writers a layout used to go through: found while sweeping it
test.describe('new content keeps out of an entered group, and keeps its paint', () => {
  const GROUP = '<g id="grp" stroke="blue"><rect id="r1" width="9" height="9" stroke="none"/></g>'

  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate((drawing) => window.svgEditor.svgCanvas.setSvgString(drawing), svg(layer('Layer 1', '', GROUP) + layer('Two', '', '')))
  })

  for (const [name, act, layerName] of [['a new layer', 'createLayer', 'New'], ['another layer', 'setCurrentLayer', 'Two']]) {
    test(`switching to ${name} leaves the group`, async ({ page }) => {
      const parent = await page.evaluate(([act, layerName]) => {
        const c = window.svgEditor.svgCanvas
        c.setContext(c.getElement('grp'))
        c[act](layerName)
        const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'drawn', width: 3, height: 3 } })
        return el.parentNode.querySelector(':scope > title')?.textContent ?? el.parentNode.id
      }, [act, layerName])
      expect(parent).toBe(layerName)
    })
  }

  test('a pasted group keeps a child\'s "no stroke"', async ({ page }) => {
    const stroke = await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([c.getElement('grp')])
      c.copySelectedElements()
      await c.pasteElements('in_place')
      return c.getSelectedElements()[0].firstElementChild.getAttribute('stroke')
    })
    expect(stroke).toBe('none')
  })
})
