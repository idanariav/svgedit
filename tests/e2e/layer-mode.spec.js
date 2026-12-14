import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Layer mode (ext-layer_view): Focus locks and fades every layer but the current one; All makes every layer selectable.
test.describe('Layer mode', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <text id="t1" x="100" y="100" font-size="30">Hello</text>
        <rect id="r1" x="100" y="300" width="60" height="60" fill="#f00"/>
      </g>
      <g class="layer"><title>Layer 2</title>
        <text id="t2" x="300" y="100" font-size="30">Other</text>
      </g>
    </svg>`)
  })

  const enterAll = (page) => page.evaluate(() => {
    window.svgEditor.svgCanvas.setCurrentLayer('Layer 2')
    window.svgEditor.commands.run('tool_layerView')
    document.querySelector('#layer_focus_badge button[data-mode="all"]').click()
  })
  const dblclick = (page, x, y) => page.evaluate(([px, py]) => window.svgEditor.automation.pointer([{ kind: 'dblclick', x: px, y: py }]), [x, y])

  test('in All, a text on another layer than the current one can be edited', async ({ page }) => {
    await enterAll(page)
    await dblclick(page, 130, 92)
    await page.keyboard.type('XY')
    await page.keyboard.press('Backspace')
    // typing reached the text (where the caret lands in it depends on the fonts installed, so only that the X went in)
    expect(await page.evaluate(() => {
      const text = document.getElementById('t1').textContent
      return {
        mode: window.svgEditor.svgCanvas.getMode(),
        typed: text.length === 6 && text.replace('X', '') === 'Hello',
        group: window.svgEditor.svgCanvas.getCurrentGroup()?.id ?? null
      }
    })).toEqual({ mode: 'textedit', typed: true, group: null })
  })

  test('in All, a double-click on a shape on another layer does not enter its layer as a group', async ({ page }) => {
    await enterAll(page)
    await dblclick(page, 130, 330)
    expect(await page.evaluate(() => ({
      group: window.svgEditor.svgCanvas.getCurrentGroup()?.id ?? null,
      dimmed: window.svgEditor.svgCanvas.interactionStyle.text().includes('context-dim')
    }))).toEqual({ group: null, dimmed: false })
  })

  test('Focus locks the other layers without saving the locks; a saved lock stays as it was', async ({ page }) => {
    const r = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.createLayer('Layer 3') // the new layer becomes current
      c.setLayerLocked('Layer 1', true) // the user's own lock
      window.svgEditor.commands.run('tool_layerView')
      const during = c.getSvgString()
      const shown = ['Layer 1', 'Layer 2', 'Layer 3'].map((n) => c.getLayerLocked(n))
      const rect = c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { x: 10, y: 10, width: 20, height: 20, id: c.getNextId() } })
      const landedOn = c.getCurrentDrawing().getLayerName(Array.from(c.getSvgContent().querySelectorAll('g.layer')).indexOf(rect.parentNode))
      window.svgEditor.commands.run('tool_layerView')
      return {
        lockedInSave: (during.match(/se:locked="true"/g) ?? []).length,
        shown,
        landedOn,
        after: ['Layer 1', 'Layer 2', 'Layer 3'].map((n) => c.getLayerLocked(n))
      }
    })
    expect(r).toEqual({ lockedInSave: 1, shown: [true, true, false], landedOn: 'Layer 3', after: [true, false, false] })
  })
})
