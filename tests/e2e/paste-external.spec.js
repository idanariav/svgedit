import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// What Cmd / Ctrl+V does with text that came from outside the editor: an SVG copied from another app or a web page, or
// text that only looks like the editor's own clipboard.

const NS = 'xmlns="http://www.w3.org/2000/svg"'
const SQUARE = `<svg ${NS} width="100" height="100"><rect width="100" height="100"/></svg>`

test.beforeEach(async ({ page }) => {
  await visitAndApproveStorage(page)
  await page.evaluate(() => sessionStorage.removeItem(window.svgEditor.svgCanvas.getClipboardID()))
})

const paste = (page, text) => page.evaluate((text) => window.svgEditor.commands.tryRun('paste', { text }, 'keyboard'), text)

/** the selection's box on screen against the middle of the view, in document units */
const placed = (page) => page.evaluate(() => {
  const ed = window.svgEditor
  const c = ed.svgCanvas
  const el = c.getSelectedElements()[0]
  const box = el.getBoundingClientRect()
  const centre = c.frames.docPoint(box.x + box.width / 2, box.y + box.height / 2)
  const view = ed.viewCentre()
  return { parent: el.parentElement.id || el.parentElement.getAttribute('class'), off: Math.hypot(centre.x - view.x, centre.y - view.y), width: box.width / c.getZoom() }
})

test('a JSON array copied from a note is not turned into elements', async ({ page }) => {
  for (const text of ['["alpha","beta"]', '[1,2]', '[{"name":"x"}]', '[]']) {
    await paste(page, text)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurrentDrawing().getCurrentLayer().querySelectorAll('*:not(title)').length), text).toBe(0)
  }
})

test('text that is not a drawing leaves the editor\'s own copy to be pasted', async ({ page }) => {
  await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.selectOnly([c.addSVGElementsFromJson({ element: 'rect', attr: { id: c.getNextId(), x: 10, y: 10, width: 30, height: 30 } })])
    c.copySelectedElements()
  })
  await paste(page, '["alpha"]')
  await paste(page, 'the <svg> element and </svg>')
  expect(await page.evaluate(() => Array.from(window.svgEditor.svgCanvas.getCurrentDrawing().getCurrentLayer().querySelectorAll('*:not(title)'), (e) => e.localName))).toEqual(['rect', 'rect', 'rect'])
})

test('an inline <svg> with no xmlns, as copied from a web page, pastes', async ({ page }) => {
  await paste(page, '<svg viewBox="0 0 24 24"><path d="M0 0H24V24Z"/></svg>')
  expect(await page.evaluate(() => window.svgEditor.svgCanvas.getCurrentDrawing().getCurrentLayer().querySelectorAll('path').length)).toBe(1)
})

test('a pasted SVG has the same size at any zoom and lands in the middle of the view', async ({ page }) => {
  await paste(page, SQUARE)
  const before = await placed(page)
  await page.evaluate(() => {
    const ed = window.svgEditor
    ed.svgCanvas.clear()
    ed.updateCanvas()
    ed.zoomImage(4)
    ed.workarea.scrollBy(-600, -500)
  })
  await paste(page, SQUARE)
  const after = await placed(page)
  expect(after.width).toBeCloseTo(before.width, 0)
  expect(before.off).toBeLessThan(1)
  expect(after.off).toBeLessThan(1)
})

test('a pasted SVG leaves the entered group, as any paste does', async ({ page }) => {
  await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    const g = c.addSVGElementsFromJson({ element: 'g', attr: { id: 'turned', transform: 'scale(2)' }, children: [{ element: 'rect', attr: { id: 'r0', x: 10, y: 10, width: 20, height: 20 } }] })
    c.setContext(g)
  })
  await paste(page, SQUARE)
  const at = await placed(page)
  expect(at.parent).not.toBe('turned')
  expect(at.off).toBeLessThan(1)
  expect(at.width).toBeCloseTo(160, 0)
})

test('a pasted SVG stays out of a locked layer', async ({ page }) => {
  await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    c.createLayer('Top')
    c.getCurrentDrawing().setLayerLocked('Top', true)
  })
  await paste(page, SQUARE)
  expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].parentElement.querySelector('title').textContent)).toBe('Layer 1')
})

test('pasting an SVG is one undo step and leaves no <symbol> behind, whatever else the drawing references', async ({ page }) => {
  const result = await page.evaluate(async (svg) => {
    const ed = window.svgEditor
    const c = ed.svgCanvas
    c.findDefs().insertAdjacentHTML('beforeend', '<symbol xmlns="http://www.w3.org/2000/svg" id="s0"><rect width="5" height="5"/></symbol>')
    c.addSVGElementsFromJson({ element: 'use', attr: { id: 'u0', href: '#s0' } })
    const symbols = () => Array.from(c.getSvgContent().querySelectorAll('symbol'), (s) => s.id)
    const before = c.undoMgr.getUndoStackSize()
    ed.commands.tryRun('paste', { text: svg }, 'keyboard')
    const steps = c.undoMgr.getUndoStackSize() - before
    const pasted = symbols()
    ed.commands.run('tool_undo')
    const undone = symbols()
    ed.commands.run('tool_redo')
    return { steps, pasted, undone, redone: symbols() }
  }, SQUARE)
  expect(result).toEqual({ steps: 1, pasted: ['s0'], undone: ['s0'], redone: ['s0'] })
})

test('ungrouping an imported SVG takes its <symbol> with it, and undo brings both back', async ({ page }) => {
  const result = await page.evaluate((svg) => {
    const ed = window.svgEditor
    const c = ed.svgCanvas
    c.findDefs().insertAdjacentHTML('beforeend', '<symbol xmlns="http://www.w3.org/2000/svg" id="s0"><rect width="5" height="5"/></symbol>')
    c.addSVGElementsFromJson({ element: 'use', attr: { id: 'u0', href: '#s0' } })
    const symbols = () => c.getSvgContent().querySelectorAll('symbol').length
    c.selectOnly([c.importSvgString(svg)])
    const imported = symbols()
    ed.commands.run('tool_ungroup')
    const ungrouped = symbols()
    ed.commands.run('tool_undo')
    return { imported, ungrouped, undone: symbols(), problems: c.checkDrawing() }
  }, SQUARE)
  expect(result).toEqual({ imported: 2, ungrouped: 1, undone: 2, problems: [] })
})

test('a paste lands in the middle of the view inside a moved Draw Inside shape too', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.svgEditor
    const c = ed.svgCanvas
    const q = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'q', x: 400, y: 300, width: 160, height: 160 } })
    c.selectOnly([q])
    c.copySelectedElements()
    q.remove()
    const base = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'base', x: 50, y: 50, width: 200, height: 200, fill: '#fff' } })
    c.selectOnly([base])
    ed.commands.run('draw_inside')
    c.getCurrentGroup().parentElement.setAttribute('transform', 'translate(150 60) scale(2)')
  })
  // the editor's own copy first, then an SVG from outside: each lands in the view, at its own size
  for (const text of [undefined, SQUARE]) {
    await paste(page, text)
    const at = await placed(page)
    expect(at.off, String(text)).toBeLessThan(1)
    expect(at.width, String(text)).toBeCloseTo(160, 0)
  }
})

test('a paste lands in the middle of the view inside the mask of a moved, scaled object', async ({ page }) => {
  await page.evaluate(() => {
    const ed = window.svgEditor
    const c = ed.svgCanvas
    const shape = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'm', x: 0, y: 0, width: 100, height: 100, fill: '#fff' } })
    const top = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'o', x: 0, y: 0, width: 100, height: 100 } })
    c.selectOnly([shape, top])
    ed.commands.run('tool_mask_set')
    const masked = c.getSelectedElements()[0]
    masked.setAttribute('transform', 'translate(150 60) scale(2)')
    ed.commands.run('clipmask_edit')
  })
  await paste(page, SQUARE)
  const off = await page.evaluate(() => {
    const ed = window.svgEditor
    const c = ed.svgCanvas
    const el = c.getSelectedElements()[0]
    // the mask's content is in the masked object's numbers
    const masked = c.getSvgContent().querySelector('[mask]')
    const box = c.getStrokedBBox([el])
    const at = new window.DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(masked.transform.baseVal.consolidate().matrix)
    const view = ed.viewCentre()
    return Math.hypot(at.x - view.x, at.y - view.y)
  })
  expect(off).toBeLessThan(1)
})
