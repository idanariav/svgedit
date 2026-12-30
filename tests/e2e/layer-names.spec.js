import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A layer's name is any text the user types: it must not be split, escaped or taken for another layer by the panel.
const DRAWING = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer"><title>A</title><rect id="r" x="20" y="20" width="60" height="40" fill="#ff0000" /></g>
  <g class="layer"><title>Sky, clouds :: far</title></g>
  <g class="layer"><title>B</title></g>
</svg>`

test('the move-to-layer list offers each layer once, under its whole name', async ({ page }) => {
  await visitAndApproveStorage(page)
  await setSvgSource(page, DRAWING)
  const options = await page.evaluate(() => {
    window.svgEditor.rightPanel.populateLayers()
    const select = document.querySelector('#selLayerNames').shadowRoot.querySelector('select')
    const canvas = window.svgEditor.svgCanvas
    return [...select.options].slice(0, -1).map((o) => [o.textContent, canvas.getElement(o.value)?.querySelector(':scope > title').textContent])
  })
  expect(options).toEqual([['B', 'B'], ['Sky, clouds :: far', 'Sky, clouds :: far'], ['A', 'A']])
})

// A loaded file may repeat a layer name: each row, option and lock is its own layer's.
const TWINS = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer" display="none" xmlns:se="http://svg-edit.googlecode.com" se:locked="true"><title>X</title></g>
  <g class="layer"><title>X</title><rect id="r" x="20" y="20" width="60" height="40" fill="#ff0000" /></g>
</svg>`

test('two layers with one name each keep their own eye, lock, option and Focus lock', async ({ page }) => {
  test.info().annotations.push({ type: 'allow-corrupt-drawing', description: 'layer-name-duplicate is what the test loads' })
  await visitAndApproveStorage(page)
  await setSvgSource(page, TWINS)
  const seen = await page.evaluate(() => {
    const { svgEditor } = window
    const canvas = svgEditor.svgCanvas
    svgEditor.rightPanel.populateLayers()
    const rows = [...document.querySelectorAll('#layerlist tr.layer')].map((tr) => ({
      hidden: tr.querySelector('.layervis').classList.contains('layerinvis'),
      locked: tr.querySelector('.layerlock').classList.contains('locked')
    }))
    const layers = svgEditor.automation.inspect().layers.map((l) => [l.visible, l.locked, l.current, l.childCount])
    // move the rect into the bottom one by its own entry in the list (unlocked first)
    const groups = [...canvas.getSvgContent().querySelectorAll(':scope > g.layer')]
    canvas.setLayerLocked(groups[0], false)
    canvas.selectOnly([document.querySelector('#svgcontent #r')], true)
    const select = document.querySelector('#selLayerNames')
    const options = [...select.shadowRoot.querySelector('select').options].slice(0, -1)
    const pick = () => select.dispatchEvent(new CustomEvent('change', { detail: { value: options[1].value } }))
    // hidden, it takes nothing in; shown, it is the one its entry names
    pick()
    const refused = document.querySelector('#svgcontent #r').parentNode === groups[1]
    canvas.setLayerVisibility(groups[0], true)
    canvas.selectOnly([document.querySelector('#svgcontent #r')], true)
    pick()
    const movedDown = document.querySelector('#svgcontent #r').parentNode === groups[0]
    svgEditor.commands.run('tool_layerView')
    const focus = groups.map((g) => canvas.getLayerLocked(g))
    return { rows, layers, options: options.map((o) => o.textContent), refused, movedDown, focus }
  })
  expect(seen.rows).toEqual([{ hidden: false, locked: false }, { hidden: true, locked: true }])
  expect(seen.layers).toEqual([[false, true, false, 0], [true, false, true, 1]])
  expect(seen.options).toEqual(['X', 'X'])
  expect(seen.refused).toBe(true)
  expect(seen.movedDown).toBe(true)
  expect(seen.focus).toEqual([true, false])
})
