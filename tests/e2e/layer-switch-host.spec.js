import { test, expect } from './fixtures.js'
import { mountHost, openLeaf, clickInto } from './host-harness.js'

// A click on a layer row makes that layer current, in whichever leaf the panel belongs to (user report 2026-12-12:
// "I press it but the active layer remains the same. If I exit and reopen the drawing it works").

const twoLayers = (ns) => `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer"><title>Back</title><rect id="${ns}_r1" x="100" y="100" width="80" height="60" fill="#f00"/></g>
  <g class="layer"><title>Front</title><rect id="${ns}_r2" x="300" y="100" width="80" height="60" fill="#00f"/></g>
</svg>`

const current = (page, id) => page.evaluate((id) => window.host.canvas(id).getCurrentDrawing().getCurrentLayerName(), id)

/** Show leaf `id`'s Layers tab. */
async function openLayersTab (page, id) {
  await page.evaluate((id) => {
    const c = window.host.leaves.get(id).container
    c.scrollIntoView()
    const icon = c.querySelector('#sidepanel_rail .rail_btn[data-panel="layers"]')
    if (icon.getAttribute('aria-expanded') !== 'true') icon.click()
  }, id)
}

/** A real click on the name of layer `name` in leaf `id`'s Layers panel. */
async function clickLayerRow (page, id, name) {
  const box = await page.evaluate(async ({ id, name }) => {
    // the panel redraws on the next frame after a tab opens or a leaf changes: measure after it, or the row moves
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const c = window.host.leaves.get(id).container
    const td = [...c.querySelectorAll('#layerlist tr.layer td.layername')].find((t) => t.textContent === name)
    td.scrollIntoView({ block: 'center' })
    const r = td.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, { id, name })
  await page.mouse.click(box.x, box.y)
}

test.describe('layer rows with two leaves', () => {
  test.beforeEach(async ({ page }) => {
    await mountHost(page)
    await page.evaluate(async (svg) => { await window.host.load('a', svg) }, twoLayers('a'))
    await openLeaf(page, 'b', twoLayers('b'))
  })

  for (const id of ['a', 'b']) {
    test(`a click on a layer row in leaf ${id} makes that layer current there`, async ({ page }) => {
      const other = id === 'a' ? 'b' : 'a'
      await clickInto(page, id)
      await page.evaluate((id) => window.host.activate(id), id)
      await openLayersTab(page, id)
      const otherBefore = await current(page, other)
      await clickLayerRow(page, id, 'Back')
      expect(await current(page, id)).toBe('Back')
      await clickLayerRow(page, id, 'Front')
      expect(await current(page, id)).toBe('Front')
      await clickLayerRow(page, id, 'Back')
      expect(await current(page, id)).toBe('Back')
      expect(await current(page, other)).toBe(otherBefore)
    })
  }

  test('after moving between leaves, rows still switch layers in each', async ({ page }) => {
    for (const id of ['a', 'b', 'a', 'b']) {
      await clickInto(page, id)
      await page.evaluate((id) => window.host.activate(id), id)
      await openLayersTab(page, id)
      await clickLayerRow(page, id, 'Back')
      expect(await current(page, id)).toBe('Back')
      await clickLayerRow(page, id, 'Front')
      expect(await current(page, id)).toBe('Front')
    }
  })
})
