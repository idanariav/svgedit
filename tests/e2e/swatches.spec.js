import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Palette links (core/swatches.ts): an object painted from a palette colour follows that colour when the palette is edited.

test.describe('Palette links', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'a', x: 10, y: 10, width: 40, height: 40, fill: '#00ff00' } })
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'b', x: 80, y: 10, width: 40, height: 40, fill: '#00ff00' } })
    })
  })

  test('a palette click paints and links in one undo step; editing the colour recolours the linked objects', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      const palette = ed.$id('palette')
      const fill = (id) => document.getElementById(id).getAttribute('fill')
      const slot = (i) => palette.shadowRoot.querySelector(`.palette_item[data-index="${i}"]`)
      c.selectOnly([document.getElementById('a'), document.getElementById('b')], true)
      const steps = c.undoMgr.getUndoStackSize()
      slot(6).click() // #ef4444
      const painted = [fill('a'), fill('b')]
      const link = document.getElementById('a').getAttribute('se:fill-swatch')
      const oneStep = c.undoMgr.getUndoStackSize() - steps
      // b is darkened by hand afterwards: it no longer holds the palette colour
      document.getElementById('b').setAttribute('fill', '#b91c1c')
      palette._changeColors(() => { palette._overrides[6] = '#0000ff' })
      const edited = [fill('a'), fill('b')]
      const letGo = document.getElementById('b').hasAttribute('se:fill-swatch')
      c.undoMgr.undo()
      return { painted, link, oneStep, edited, letGo, undone: fill('a') }
    })
    expect(out.painted).toEqual(['#ef4444', '#ef4444'])
    expect(out.link).toBe('p6')
    expect(out.oneStep).toBe(1)
    expect(out.edited).toEqual(['#0000ff', '#b91c1c'])
    expect(out.letGo).toBe(false)
    expect(out.undone).toBe('#ef4444')
  })

  test('the swatch_apply command paints the selection from a slot, for the stroke too', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      ed.svgCanvas.selectOnly([document.getElementById('a')], true)
      ed.commands.run('swatch_apply', { slot: 'p1', prop: 'stroke' })
      const a = document.getElementById('a')
      return { stroke: a.getAttribute('stroke'), link: a.getAttribute('se:stroke-swatch'), unknown: ed.commands.tryRun?.('swatch_apply', { slot: 'p999' }) }
    })
    expect(out.stroke).toBe('#111827')
    expect(out.link).toBe('p1')
  })

  test('the "none" slot paints without a link', async ({ page }) => {
    const link = await page.evaluate(() => {
      const ed = window.svgEditor
      ed.svgCanvas.selectOnly([document.getElementById('a')], true)
      ed.$id('palette').shadowRoot.querySelector('.palette_item[data-index="0"]').click()
      return document.getElementById('a').hasAttribute('se:fill-swatch')
    })
    expect(link).toBe(false)
  })
})
