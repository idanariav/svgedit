import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Blur field (debug log of 2026-12-14): its clicks in a row are one undo step, and a blur on a shape with a shadow
// keeps the shadow.
test.describe('the Blur field', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><rect id="r" x="100" y="100" width="200" height="120" fill="#3366cc"/></g>
    </svg>`)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.undoMgr.resetUndoStack()
      c.selectOnly([c.getElement('r')], true)
    })
  })

  const clickUp = (page, times) => page.evaluate(async (n) => {
    const field = window.svgEditor.$id('blur')
    for (let i = 0; i < n; i++) {
      field.$upBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
      field.$upBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true, cancelable: true }))
      window.dispatchEvent(new MouseEvent('mouseup'))
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
  }, times)

  test('clicks on its arrow in a row are one undo step, and one undo takes them all back', async ({ page }) => {
    await clickUp(page, 4)
    await page.waitForTimeout(1200)
    const after = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      return { blur: String(c.getBlur(c.getElement('r'))), undo: c.undoMgr.getUndoStackSize() }
    })
    expect(after).toEqual({ blur: '2', undo: 1 })
    const undone = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.undoMgr.undo()
      return c.getElement('r').hasAttribute('filter')
    })
    expect(undone).toBe(false)
  })

  test('a blur on a shape with a shadow keeps the shadow', async ({ page }) => {
    const result = await page.evaluate(() => {
      const { svgCanvas: c, fxFilter: fx } = window.svgEditor
      const rect = c.getElement('r')
      fx.writeEffects(rect, { ...fx.readEffects(rect), shadow: { dx: 4, dy: 4, blur: 2, color: '#000000', opacity: 0.5 } })
      c.selectOnly([rect], true)
      c.setBlur(3, true)
      const spec = fx.readEffects(rect)
      return { shadow: Boolean(spec.shadow), blur: spec.blur, filter: rect.getAttribute('filter') }
    })
    expect(result).toEqual({ shadow: true, blur: { amount: 3 }, filter: 'url(#r_fx)' })
  })
})
