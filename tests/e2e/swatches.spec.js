import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Global swatches (core/swatches.ts): named colours in the drawing that objects link to.

test.describe('Global swatches', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'a', x: 10, y: 10, width: 40, height: 40, fill: '#00ff00' } })
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'b', x: 80, y: 10, width: 40, height: 40, fill: '#00ff00' } })
    })
  })

  test('a swatch paints and links; editing it recolours the objects; undo is one step', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      const fill = (id) => document.getElementById(id).getAttribute('fill')
      ed.commands.run('swatch_add', { color: '#ff0000', name: 'Brand' })
      c.selectOnly([document.getElementById('a'), document.getElementById('b')], true)
      ed.commands.run('swatch_apply', { name: 'Brand', prop: 'fill' })
      const applied = [fill('a'), fill('b')]
      const link = c.swatches.linkOf('fill')
      const steps = c.undoMgr.getUndoStackSize()
      ed.commands.run('swatch_update', { name: 'Brand', color: '#0000ff' })
      const edited = [fill('a'), fill('b')]
      const oneStep = c.undoMgr.getUndoStackSize() - steps
      c.undoMgr.undo()
      const undone = [fill('a'), fill('b')]
      c.undoMgr.redo()
      ed.commands.run('swatch_delete', { name: 'Brand' })
      return {
        applied,
        link,
        edited,
        oneStep,
        undone,
        afterDelete: [fill('a'), document.getElementById('a').hasAttribute('se:fill-swatch')],
        swatches: c.swatches.list()
      }
    })
    expect(out.applied).toEqual(['#ff0000', '#ff0000'])
    expect(out.link).toEqual({ name: 'Brand', tint: 100 })
    expect(out.edited).toEqual(['#0000ff', '#0000ff'])
    expect(out.oneStep).toBe(1)
    expect(out.undone).toEqual(['#ff0000', '#ff0000'])
    expect(out.afterDelete).toEqual(['#0000ff', false])
    expect(out.swatches).toEqual([])
  })

  test('the palette shows the swatches; a click applies one to the selection', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      ed.commands.run('swatch_add', { color: '#ff0000', name: 'Brand' })
      ed.svgCanvas.selectOnly([document.getElementById('a')], true)
      const palette = ed.$id('palette')
      palette.setSwatches(ed.svgCanvas.swatches.list())
      const item = palette.shadowRoot.querySelector('#js-se-swatch-list .palette_item')
      item.click()
      return { shown: !!item, fill: document.getElementById('a').getAttribute('fill'), link: document.getElementById('a').getAttribute('se:fill-swatch') }
    })
    expect(out.shown).toBe(true)
    expect(out.fill).toBe('#ff0000')
    expect(out.link).toBe('Brand')
  })

  test('a tint is a lighter mix and follows the swatch', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      ed.commands.run('swatch_add', { color: '#000000', name: 'Ink' })
      ed.svgCanvas.selectOnly([document.getElementById('a')], true)
      ed.commands.run('swatch_apply', { name: 'Ink', prop: 'stroke', tint: 50 })
      const a = document.getElementById('a')
      const first = a.getAttribute('stroke')
      ed.commands.run('swatch_update', { name: 'Ink', color: '#ff0000' })
      return [first, a.getAttribute('stroke')]
    })
    expect(out).toEqual(['#808080', '#ff8080'])
  })
})
