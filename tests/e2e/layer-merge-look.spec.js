// Merge Selected, Flatten Artwork and Merge Down keep every object looking and exporting as it did.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

const layer = (name, attrs, body) => `<g class="layer" ${attrs}><title>${name}</title>${body}</g>`
const rect = (id, x, attrs = 'fill="red"') => `<rect id="${id}" x="${x}" y="10" width="20" height="20" ${attrs}/>`
const bare = (id, x) => rect(id, x, '')

const load = (page, layers) => page.evaluate((s) => window.svgEditor.svgCanvas.setSvgString(
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com" width="640" height="480">${s}</svg>`
), layers)

/** What each rect is drawn with (its own and its ancestors' say), and whether it is exported. */
const look = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#svgcontent rect[id]')].map((el) => {
  let opacity = 1
  let shown = true
  let notes = false
  for (let cur = el; cur.id !== 'svgcontent'; cur = cur.parentElement) {
    opacity *= Number(cur.getAttribute('opacity') ?? 1)
    if (cur.getAttribute('display') === 'none') shown = false
    if (cur.getAttribute('se:comment') === 'true') notes = true
  }
  return [el.id, { fill: window.getComputedStyle(el).fill, opacity: Math.round(opacity * 100) / 100, shown, notes }]
})))

const run = (page, id, params) => page.evaluate(([id, params]) => {
  try { window.svgEditor.commands.run(id, params); return null } catch (e) { return e.message }
}, [id, params])
const layerCount = (page) => page.evaluate(() => document.querySelectorAll('#svgcontent > g.layer').length)
const content = (page) => page.evaluate(() => [...document.querySelectorAll('#svgcontent > g.layer')].map((g) => g.outerHTML.replace(/ id="layer_\d+"/g, '')).join(''))

test.describe('Merging layers keeps the drawing', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  const faded = layer('A', '', rect('a', 0)) + layer('B', 'opacity="0.4" fill="blue"', bare('b', 30))
  const keeps = {
    'a faded, painted layer merged down': [faded, 'layer_merge_selected', 'A,B'],
    'art merged into a faded layer': [layer('A', 'opacity="0.3"', rect('a', 0)) + layer('B', '', rect('b', 30, 'opacity="0.5"')), 'layer_flatten', 'A'],
    'art merged into a painted layer': [layer('A', 'fill="blue"', bare('a', 0)) + layer('B', '', bare('b', 30)), 'layer_merge_selected', 'A,B'],
    'a hidden layer merged into a shown one': [layer('A', '', rect('a', 0)) + layer('B', 'display="none"', rect('b', 30)), 'layer_merge_selected', 'A,B'],
    'a shown layer merged into a hidden one': [layer('A', 'display="none"', rect('a', 0)) + layer('B', '', rect('b', 30)), 'layer_merge_selected', 'A,B']
  }
  for (const [name, [drawing, id, layers]] of Object.entries(keeps)) {
    test(name, async ({ page }) => {
      await load(page, drawing)
      const before = await look(page)
      const markup = await content(page)
      expect(await run(page, id, { layers })).toBe(null)
      expect(await layerCount(page)).toBe(1)
      expect(await look(page)).toEqual(before)
      await run(page, 'tool_undo')
      expect(await content(page)).toBe(markup)
    })
  }

  const notes = layer('A', '', rect('a', 0)) + layer('N', 'se:comment="true"', rect('b', 30))
  const refused = {
    'flatten into a comment layer': [notes, 'layer_flatten', 'N'],
    'merge notes with art': [notes, 'layer_merge_selected', 'A,N'],
    'flatten into a hidden layer': [layer('A', '', rect('a', 0)) + layer('B', 'display="none"', rect('b', 30)), 'layer_flatten', 'B'],
    'merge a clipped layer': ['<defs><clipPath id="c"><rect width="5" height="5"/></clipPath></defs>' + layer('A', '', rect('a', 0)) + layer('B', 'clip-path="url(#c)"', rect('b', 30)), 'layer_merge_selected', 'A,B']
  }
  for (const [name, [drawing, id, layers]] of Object.entries(refused)) {
    test(`refuses to ${name}`, async ({ page }) => {
      await load(page, drawing)
      const markup = await content(page)
      expect(await run(page, id, { layers })).toEqual(expect.any(String))
      expect(await content(page)).toBe(markup)
    })
  }

  test('Merge Down and Merge All refuse or keep the look too, and the menu says why', async ({ page }) => {
    await load(page, notes)
    let markup = await content(page)
    // the current (top) layer is the comment layer
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.mergeLayer())).toContain('comment layer')
    expect(await content(page)).toBe(markup)

    await page.evaluate(() => { window.__alerts = []; window.seAlert = (t) => window.__alerts.push(t) })
    await page.evaluate(() => window.svgEditor.rightPanel.lmenuFunc({ detail: { trigger: 'command', command: 'layer_flatten', params: { layers: 'N' } } }))
    expect(await page.evaluate(() => window.__alerts)).toEqual([expect.stringContaining('comment layer')])

    await load(page, faded)
    const before = await look(page)
    markup = await content(page)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.mergeLayer())).toBe(null)
    expect(await look(page)).toEqual(before)
    await run(page, 'tool_undo')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.mergeAllLayers())).toBe(null)
    expect(await look(page)).toEqual(before)
  })
})
