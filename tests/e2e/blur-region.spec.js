import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A blurred shape is drawn, and its blur is not cut off: the filter region is sized from what wears it (the default
// region, a share of the geometry box, hid a horizontal line and clipped small shapes).
test.describe('the region of a blur', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <defs><filter id="ds"><feGaussianBlur in="SourceAlpha" stdDeviation="4"/><feOffset dx="5" dy="5" result="o"/><feMerge><feMergeNode in="o"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
      <g class="layer"><title>Layer 1</title>
      <line id="h" x1="100" y1="50" x2="300" y2="50" stroke="#000" stroke-width="8"/>
      <path id="v" d="M400 50L400 250" stroke="#000" stroke-width="20" fill="none"/>
      <rect id="s" x="100" y="150" width="20" height="20" fill="#000"/>
      <g id="g"><line id="gl" x1="100" y1="250" x2="300" y2="250" stroke="#000" stroke-width="8"/></g>
      <rect id="f" x="450" y="300" width="100" height="100" fill="#000" filter="url(#ds)"/>
      </g></svg>`)
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.undoMgr.resetUndoStack()
      window.blur = (id, value) => {
        const c = window.svgEditor.svgCanvas
        c.selectOnly([c.getElement(id)], true)
        c.setBlur(value)
      }
      /** The saved drawing's alpha at each point, as any viewer renders it. */
      window.alphaAt = async (points) => {
        const img = new Image()
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(window.svgEditor.svgCanvas.getSvgString())
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 480
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0)
        return points.map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3] > 10)
      }
    })
  })

  test('flat lines, a group of one and a small shape are drawn with their whole blur', async ({ page }) => {
    const seen = await page.evaluate(async () => {
      window.blur('h', 2)
      window.blur('v', 2)
      window.blur('s', 3)
      window.blur('g', 2)
      // on each shape, and a little past its edge where the blur reaches
      return window.alphaAt([[200, 50], [200, 57], [400, 150], [413, 150], [110, 160], [110, 174], [200, 250], [200, 257]])
    })
    expect(seen).toEqual(Array(8).fill(true))
  })

  test('the region follows the shape through a resize, a stroke change, a duplicate, and undo', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      window.blur('h', 2)
      const first = c.getElement('h_blur').outerHTML
      // the line gets longer and moves down
      c.setElementAttributes('Move end', c.getElement('h'), { x2: '500', y1: '120', y2: '120' })
      const moved = await window.alphaAt([[480, 120], [480, 127]])
      c.undoMgr.undo()
      const undone = c.getElement('h_blur').outerHTML === first
      c.undoMgr.redo()
      const redone = await window.alphaAt([[480, 127]])
      c.selectOnly([c.getElement('h')], true)
      c.setStrokeWidth(30)
      const thick = await window.alphaAt([[200, 137]])
      c.selectOnly([c.getElement('h')], true)
      c.cloneSelectedElements(0, 100)
      const copied = await window.alphaAt([[200, 220], [200, 237]])
      // no longer flat: back to a region in box units
      c.setElementAttributes('Tilt', c.getElement('h'), { y2: '200' })
      return { moved, undone, redone, thick, copied, units: c.getElement('h_blur').getAttribute('filterUnits') }
    })
    expect(out).toEqual({ moved: [true, true], undone: true, redone: [true], thick: [true], copied: [true, true], units: null })
  })

  test('Duplicate Layer gives the copy a blur of its own', async ({ page }) => {
    const out = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      window.blur('h', 2)
      const name = c.getCurrentDrawing().getCurrentLayerName()
      c.cloneLayer('copy')
      const copy = c.getCurrentDrawing().getCurrentLayer().querySelector('line')
      c.setCurrentLayer(name)
      window.blur('h', 9)
      const values = [c.getBlur(c.getElement('h')), c.getBlur(copy)].map(String)
      c.undoMgr.undo()
      c.undoMgr.undo()
      return { values, layers: c.getCurrentDrawing().getNumLayers(), filters: c.getSvgContent().querySelectorAll('filter[data-blur]').length }
    })
    expect(out).toEqual({ values: ['9', '2'], layers: 1, filters: 1 })
  })

  test('a filter that is not a blur is not read as one, nor removed by the Blur field', async ({ page }) => {
    const out = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const read = String(c.getBlur(c.getElement('f')))
      window.blur('f', 0)
      return { read, filter: c.getElement('f').getAttribute('filter'), steps: c.undoMgr.getUndoStackSize() }
    })
    expect(out).toEqual({ read: '0', filter: 'url(#ds)', steps: 0 })
  })

  test('ungroup, effects, hidden objects and other kinds of element keep a whole blur', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      const { fxFilter: fx } = window.svgEditor
      // a blurred group with a flat line, ungrouped: the child takes the blur with a region of its own
      window.blur('g', 2)
      c.selectOnly([c.getElement('g')], true)
      c.ungroupSelectedElement()
      const ungrouped = await window.alphaAt([[200, 250], [200, 257]])
      // a shadow takes the blur into the composer's filter, and removing it leaves no clipped line
      window.blur('h', 2)
      fx.writeEffects(c.getElement('h'), { ...fx.readEffects(c.getElement('h')), shadow: { dx: 0, dy: 30, blur: 2, color: '#000000', opacity: 1 } })
      const shadowed = await window.alphaAt([[200, 57], [200, 80]])
      // turned
      c.selectOnly([c.getElement('v')], true)
      c.setRotationAngle(30)
      window.blur('v', 2)
      const turned = await window.alphaAt([[400, 150]])
      // hidden while blurred: sized when it shows again
      c.setElementAttributes('Hide', c.getElement('s'), { display: 'none' })
      window.blur('s', 3)
      c.setElementAttributes('Show', c.getElement('s'), { display: null })
      const shown = await window.alphaAt([[110, 174]])
      // text, and a stroke width passed down by a group
      const text = c.addSVGElementsFromJson({ element: 'text', attr: { id: 't', x: 500, y: 100, 'font-size': 20, fill: '#000' } })
      text.textContent = '----'
      window.blur('t', 4)
      const t = c.getElement('t').getBBox()
      const region = c.getElement('t_blur')
      const textPad = [parseFloat(region.getAttribute('x')) / -100 * t.width >= 12, parseFloat(region.getAttribute('y')) / -100 * t.height >= 12]
      return { ungrouped, shadowed, turned, shown, textPad, findings: c.checkDrawing() }
    })
    expect(out).toEqual({ ungrouped: [true, true], shadowed: [true, true], turned: [true], shown: [true], textPad: [true, true], findings: [] })
  })
})
