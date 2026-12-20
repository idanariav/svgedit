import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// view_color_vision is a view only: it filters the layers through the interaction sheet and writes nothing to the drawing.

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
