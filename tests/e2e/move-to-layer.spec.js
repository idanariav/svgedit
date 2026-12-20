import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Moving objects to another layer keeps them where they are drawn (core/layer-ops.ts `moveSelectedToLayer`): the oracle is the
// object's rectangle on screen, which is the whole chain of transforms above it, before and after.

const TURNED_GROUP = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer"><title>Layer 1</title>
    <rect id="plain" x="300" y="300" width="40" height="30" fill="#999999" />
    <g id="grp" transform="translate(40 90) rotate(20) scale(1.5 1.2)">
      <rect id="a" x="20" y="20" width="60" height="40" fill="#ff0000" />
      <rect id="turned" x="100" y="20" width="60" height="40" fill="#00ff00" transform="rotate(30 130 40)" />
      <rect id="skewed" x="20" y="100" width="60" height="40" fill="#0000ff" transform="matrix(1 0.3 0 1 0 0)" />
    </g>
  </g>
  <g class="layer"><title>Layer 2</title></g>
</svg>`

const LAYER_WITH_TRANSFORM = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer"><title>Layer 1</title>
    <rect id="a" x="20" y="20" width="60" height="40" fill="#ff0000" />
  </g>
  <g class="layer" transform="translate(70 40) scale(0.8)"><title>Layer 2</title></g>
</svg>`

const load = async (page, markup) => {
  await visitAndApproveStorage(page)
  await setSvgSource(page, markup)
}

const rect = (page, id) => page.evaluate((id) => {
  const r = document.querySelector(`#svgcontent #${id}`).getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
}, id)

const angle = (page, id) => page.evaluate((id) => window.svgEditor.svgCanvas.getRotationAngle(document.querySelector(`#svgcontent #${id}`)), id)

const moveTo = (page, ids, layer) => page.evaluate(({ ids, layer }) => {
  const c = window.svgEditor.svgCanvas
  c.selectOnly(ids.map((id) => document.querySelector(`#svgcontent #${id}`)), true)
  return c.moveSelectedToLayer(layer)
}, { ids, layer })

const parentOf = (page, id) => page.evaluate((id) => document.querySelector(`#svgcontent #${id}`).parentElement.querySelector('title')?.textContent ?? document.querySelector(`#svgcontent #${id}`).parentElement.id, id)

const near = (got, want, eps = 0.6) => {
  for (const k of ['x', 'y', 'w', 'h']) expect(Math.abs(got[k] - want[k]), `${k}: ${got[k]} vs ${want[k]}`).toBeLessThan(eps)
}

test.describe('Move to layer keeps the place', () => {
  test('objects taken out of a turned, scaled group stay where they were drawn, in one undo step', async ({ page }) => {
    await load(page, TURNED_GROUP)
    const before = { a: await rect(page, 'a'), turned: await rect(page, 'turned'), skewed: await rect(page, 'skewed') }
    const html = await page.evaluate(() => document.querySelector('#svgcontent').outerHTML)
    const size = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    expect(await moveTo(page, ['a', 'turned', 'skewed'], 'Layer 2')).toBe(true)
    expect(await parentOf(page, 'a')).toBe('Layer 2')
    for (const id of ['a', 'turned', 'skewed']) near(await rect(page, id), before[id])
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(size + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.querySelector('#svgcontent').outerHTML)).toBe(html)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    for (const id of ['a', 'turned', 'skewed']) near(await rect(page, id), before[id])
  })

  test('a turned object keeps its turn as a readable rotation', async ({ page }) => {
    // a uniform scale, so the turns add exactly (a lopsided one shears the turn into the matrix)
    await load(page, TURNED_GROUP.replace('scale(1.5 1.2)', 'scale(1.5)'))
    const was = await angle(page, 'turned')
    const before = await rect(page, 'turned')
    await moveTo(page, ['turned'], 'Layer 2')
    near(await rect(page, 'turned'), before)
    // the group above turned it a further 20 degrees: the object now carries the whole turn, as rotate() first
    const now = await angle(page, 'turned')
    expect(Math.abs(now - (was + 20))).toBeLessThan(0.5)
    expect(await page.evaluate(() => document.querySelector('#svgcontent #turned').getAttribute('transform'))).toMatch(/^rotate\(/)
  })

  test('a plain move between plain layers writes no transform', async ({ page }) => {
    await load(page, TURNED_GROUP)
    await moveTo(page, ['plain'], 'Layer 2')
    expect(await page.evaluate(() => document.querySelector('#svgcontent #plain').hasAttribute('transform'))).toBe(false)
  })

  test('grouping objects that come from different parents keeps each where it was drawn', async ({ page }) => {
    await load(page, TURNED_GROUP)
    const before = { plain: await rect(page, 'plain'), a: await rect(page, 'a'), turned: await rect(page, 'turned') }
    const made = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const els = ['plain', 'a', 'turned'].map((id) => document.querySelector(`#svgcontent #${id}`))
      c.selectOnly(els, true)
      c.groupSelectedElements()
      return c.getSelectedElements()[0]?.tagName
    })
    expect(made).toBe('g')
    for (const id of ['plain', 'a', 'turned']) near(await rect(page, id), before[id])
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    for (const id of ['plain', 'a', 'turned']) near(await rect(page, id), before[id])
  })

  test('a layer that carries a transform: the object does not jump going in', async ({ page }) => {
    await load(page, LAYER_WITH_TRANSFORM)
    const before = await rect(page, 'a')
    await moveTo(page, ['a'], 'Layer 2')
    near(await rect(page, 'a'), before)
  })

  test('a layer that carries a transform: merging it into another keeps its objects in place', async ({ page }) => {
    await load(page, LAYER_WITH_TRANSFORM.replace('<title>Layer 2</title>', '<title>Layer 2</title><rect id="b" x="0" y="0" width="50" height="50" fill="#0000ff" />'))
    const before = await rect(page, 'b')
    await page.evaluate(() => window.svgEditor.svgCanvas.mergeLayers(['Layer 2', 'Layer 1'], 'Layer 1'))
    expect(await parentOf(page, 'b')).toBe('Layer 1')
    near(await rect(page, 'b'), before)
  })

  test('Release to Layers (Build) under a transformed layer draws every copy where its original was', async ({ page }) => {
    await load(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
  <g class="layer" transform="translate(70 40) scale(0.8)"><title>T</title>
    <rect id="p" x="20" y="20" width="60" height="40" fill="#ff0000" />
    <rect id="q" x="120" y="20" width="60" height="40" fill="#00ff00" transform="rotate(30 150 40)" />
  </g>
</svg>`)
    const before = { p: await rect(page, 'p'), q: await rect(page, 'q') }
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.releaseToLayers('T', true))).toBe(true)
    // the last new layer holds a copy of both; the originals are gone with the emptied layer
    const copies = await page.evaluate(() => [...document.querySelectorAll('#svgcontent > g.layer:last-of-type > rect')].map((r) => {
      const b = r.getBoundingClientRect()
      return { x: b.x, y: b.y, w: b.width, h: b.height }
    }))
    expect(copies).toHaveLength(2)
    near(copies[0], before.p)
    near(copies[1], before.q)
  })
})
