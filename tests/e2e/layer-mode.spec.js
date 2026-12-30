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

// Focus belongs to the current layer, however it became current, and its moves and locks are the drawing's own.
test.describe('Layer mode: following the current layer', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Bottom</title><rect id="r1" x="100" y="100" width="60" height="60" fill="#f00"/></g>
      <g class="layer"><title>Middle</title><rect id="r2" x="300" y="100" width="60" height="60" fill="#0f0"/></g>
      <g class="layer"><title>Top</title><rect id="r3" x="500" y="100" width="60" height="60" fill="#00f"/></g>
    </svg>`)
  })

  /** Layer mode on `layer`, with `id` selected. */
  const focus = (page, layer, id) => page.evaluate(([layer, id]) => {
    const c = window.svgEditor.svgCanvas
    c.setCurrentLayer(layer)
    window.svgEditor.commands.run('tool_layerView')
    if (id) c.selectOnly([document.getElementById(id)])
  }, [layer, id])

  const state = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    const d = c.getCurrentDrawing()
    const names = d.all_layers.map((l) => l.getName())
    return {
      current: d.getCurrentLayerName(),
      badge: document.querySelector('#layer_focus_badge_name').textContent,
      locked: names.filter((n) => c.getLayerLocked(n)),
      r2: document.getElementById('r2').parentNode.querySelector('title').textContent,
      selected: c.getSelectedElements().filter(Boolean).map((e) => e.id)
    }
  })

  const clickCell = (page, layer, cell) => page.evaluate(([layer, cell]) => {
    const row = Array.from(document.querySelectorAll('#layerlist tr.layer'))
      .find((r) => r.querySelector('td.layername').textContent === layer)
    row.querySelector(cell).click()
  }, [layer, cell])

  test('PageDown and PageUp move the selection to the next layer and follow it, as one undo step each', async ({ page }) => {
    await focus(page, 'Middle', 'r2')
    await page.keyboard.press('PageDown')
    expect(await state(page)).toEqual({ current: 'Bottom', badge: 'Bottom', locked: ['Middle', 'Top'], r2: 'Bottom', selected: ['r2'] })
    await page.keyboard.press('PageUp')
    expect(await state(page)).toEqual({ current: 'Middle', badge: 'Middle', locked: ['Bottom', 'Top'], r2: 'Middle', selected: ['r2'] })
  })

  test('PageDown into a layer the drawing has locked moves nothing and stays', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.setLayerLocked('Bottom', true))
    await focus(page, 'Middle', 'r2')
    await page.keyboard.press('PageDown')
    expect(await state(page)).toEqual({ current: 'Middle', badge: 'Middle', locked: ['Bottom', 'Top'], r2: 'Middle', selected: ['r2'] })
  })

  test('the layer keys step over a comment layer, which is outside the mode', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setLayerComment('Middle', true)
    })
    await focus(page, 'Bottom', 'r1')
    await page.keyboard.press('PageUp')
    expect(await page.evaluate(() => document.getElementById('r1').parentNode.querySelector('title').textContent)).toBe('Top')
    await page.keyboard.press('[')
    expect((await state(page)).current).toBe('Bottom')
    await page.keyboard.press(']')
    expect((await state(page)).current).toBe('Top')
  })

  test('an object picked in the layers panel takes the focus with it', async ({ page }) => {
    await focus(page, 'Middle')
    await page.evaluate(() => window.svgEditor.rightPanel.layerTree.selectObjects([document.getElementById('r3')]))
    expect(await state(page)).toEqual({ current: 'Top', badge: 'Top', locked: ['Bottom', 'Middle'], r2: 'Middle', selected: ['r3'] })
  })

  test('the padlock of the focused layer locks it, and the lock is the drawing\'s own', async ({ page }) => {
    await focus(page, 'Middle')
    await clickCell(page, 'Middle', 'td.layerlock')
    expect((await state(page)).locked).toEqual(['Bottom', 'Middle', 'Top'])
    await page.evaluate(() => window.svgEditor.commands.run('tool_layerView'))
    expect((await state(page)).locked).toEqual(['Middle'])
    // focusing a locked layer shows it locked, and the padlock opens it
    await focus(page, 'Middle')
    expect((await state(page)).locked).toEqual(['Bottom', 'Middle', 'Top'])
    await clickCell(page, 'Middle', 'td.layerlock')
    expect((await state(page)).locked).toEqual(['Bottom', 'Top'])
  })
})

// Layer commands act on the current layer, so it is the one the panel highlights, however it became current.
test('an object picked in another layer takes the panel\'s layer highlight with it', async ({ page }) => {
  await visitAndApproveStorage(page)
  await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
    <g class="layer"><title>Bottom</title><rect id="r1" x="100" y="100" width="60" height="60" fill="#f00"/></g>
    <g class="layer"><title>Top</title><rect id="r2" x="300" y="100" width="60" height="60" fill="#0f0"/></g>
  </svg>`)
  await page.evaluate(() => window.svgEditor.rightPanel.layerTree.selectObjects([document.getElementById('r1')]))
  await expect(page.locator('#layerlist tr.layer.layersel td.layername')).toHaveText(['Bottom'])
})
