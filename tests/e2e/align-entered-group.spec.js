import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Align and distribute are about what is on the page. Inside an entered group that is moved, flipped, scaled or turned they
// still line objects up as the screen shows them, and "page" is the page, not the group's own origin.
const SHAPES = `<rect id="a" x="100" y="100" width="40" height="20" fill="#f00"/>
  <rect id="b" x="200" y="150" width="30" height="40" fill="#0f0"/>
  <ellipse id="c" cx="300" cy="260" rx="30" ry="10" fill="#00f"/>`

const GROUPS = {
  moved: 'translate(50 70)',
  flipped: 'matrix(-1 0 0 1 500 0)',
  scaled: 'translate(20 10) scale(1.5 0.5)',
  'quarter turned': 'rotate(90 200 200)',
  turned: 'rotate(30 200 200)'
}

/** Each shape's box on the page, stroke-less shapes so the screen box is the painted one. */
const boxes = (page, ids = ['a', 'b', 'c']) => page.evaluate((ids) => ids.map((id) => {
  const el = document.getElementById(id)
  const layer = el.closest('g.layer')
  const m = layer.getScreenCTM().inverse()
  const r = el.getBoundingClientRect()
  const p = new DOMPoint(r.left, r.top).matrixTransform(m)
  const q = new DOMPoint(r.right, r.bottom).matrixTransform(m)
  return { l: p.x, t: p.y, r: q.x, b: q.y }
}), ids)

const enterAndSelect = (page, ids) => page.evaluate((ids) => {
  const c = window.svgEditor.svgCanvas
  c.setContext(document.getElementById('grp'))
  c.selectOnly(ids.map((i) => document.getElementById(i)), true)
}, ids)

// a turned ellipse's screen box is the browser's loose one, so the turned cases use rects only
for (const [name, transform] of Object.entries(GROUPS)) {
  test.describe(`Align inside a ${name} group`, () => {
    const ids = name === 'turned' ? ['a', 'b'] : ['a', 'b', 'c']
    test.beforeEach(async ({ page }) => {
      await visitAndApproveStorage(page)
      await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
        <g id="grp" transform="${transform}">${SHAPES}</g></g></svg>`)
    })

    test('align left lines up the left edges on screen', async ({ page }) => {
      const before = await boxes(page, ids)
      await enterAndSelect(page, ids)
      await page.evaluate(() => window.svgEditor.commands.run('align_left'))
      const after = await boxes(page, ids)
      const left = Math.min(...before.map((b) => b.l))
      for (const [i, b] of after.entries()) {
        expect(b.l).toBeCloseTo(left, 0)
        expect(b.t).toBeCloseTo(before[i].t, 0)
      }
    })

    test('a single object aligns to the page', async ({ page }) => {
      await enterAndSelect(page, ['a'])
      await page.evaluate(() => window.svgEditor.commands.run('align_left'))
      await page.evaluate(() => window.svgEditor.commands.run('align_top'))
      const [a] = await boxes(page, ['a'])
      expect(a.l).toBeCloseTo(0, 0)
      expect(a.t).toBeCloseTo(0, 0)
    })

    test('distribute spaces evenly on screen, and one Undo puts it back', async ({ page }) => {
      const markup = () => page.evaluate(() => document.getElementById('grp').innerHTML)
      const start = await markup()
      await enterAndSelect(page, ['a', 'b', 'c'])
      await page.evaluate(() => window.svgEditor.svgCanvas.alignSelectedElements('dh', 'page'))
      if (name !== 'turned') {
        const s = (await boxes(page)).sort((p, q) => p.l - q.l)
        const gaps = [s[0].l, s[1].l - s[0].r, s[2].l - s[1].r, 640 - s[2].r]
        for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 0)
      }
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect(await markup()).toBe(start)
    })
  })
}

test.describe('Align inside a turned group: other kinds of object', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC'
  const load = async (page, transform, inner) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><g class="layer"><title>L</title>
      <g id="grp" transform="${transform}">${inner}</g></g></svg>`)
  }
  const run = (page, ids, fn) => page.evaluate(({ ids, fn }) => {
    const c = window.svgEditor.svgCanvas
    c.setContext(document.getElementById(ids.context))
    c.selectOnly(ids.list.map((i) => document.getElementById(i)), true)
    if (fn.zoom) c.setZoom(fn.zoom)
    if (fn.key) c.keyObject.toggle(document.getElementById(fn.key))
    c.alignSelectedElements(fn.type, fn.to, fn.options)
  }, { ids, fn: { to: 'selected', ...fn } })

  test('text, image, use, a turned rect and a nested group line up in a flipped group, zoomed', async ({ page }) => {
    await load(page, 'matrix(-1 0 0 1 500 0)', `<text id="t" x="40" y="60" font-size="20">Hi</text>
      <image id="i" x="100" y="100" width="30" height="30" xlink:href="${PNG}"/>
      <defs><rect id="src" width="40" height="20"/></defs><use id="u" xlink:href="#src" x="220" y="300"/><rect id="r" x="200" y="200" width="40" height="20"/>
      <rect id="turned" x="300" y="300" width="40" height="20" transform="rotate(20 320 310)"/>
      <g id="nest"><rect x="350" y="40" width="20" height="20"/></g>`)
    const ids = ['t', 'i', 'u', 'r', 'turned', 'nest']
    const before = await boxes(page, ids)
    await run(page, { context: 'grp', list: ids }, { type: 'r', zoom: 2.5 })
    const after = await boxes(page, ids)
    const right = Math.max(...before.map((b) => b.r))
    for (const [i, b] of after.entries()) {
      expect(Math.abs(b.r - right)).toBeLessThan(2) // a text's box and its ink differ by a side bearing
      expect(b.t).toBeCloseTo(before[i].t, 0)
    }
  })

  test('nested groups, both turned: a stroked ellipse and a turned path reach the page edge by their paint', async ({ page }) => {
    await load(page, 'rotate(30 200 200)', `<g id="in" transform="rotate(15 200 200)">
      <ellipse id="e" cx="200" cy="200" rx="60" ry="20" fill="#f00" stroke="#000" stroke-width="10"/>
      <path id="p" d="M100 100 L160 100 L130 150 Z" transform="rotate(40 130 120)" fill="#00f"/></g>`)
    for (const id of ['e', 'p']) {
      await page.evaluate(() => window.svgEditor.svgCanvas.leaveContext())
      await run(page, { context: 'in', list: [id] }, { type: 'l', to: 'page' })
      // the outline sampled on the page, plus the half stroke, starts at the page's left edge
      const left = await page.evaluate((id) => {
        const el = document.getElementById(id)
        const m = el.closest('g.layer').getScreenCTM().inverse().multiply(el.getScreenCTM())
        const len = el.getTotalLength()
        let min = Infinity
        for (let i = 0; i <= 2000; i++) min = Math.min(min, el.getPointAtLength(len * i / 2000).matrixTransform(m).x)
        return min - (Number(el.getAttribute('stroke-width')) || 0) / 2
      }, id)
      expect(Math.abs(left)).toBeLessThan(0.2)
    }
  })

  test('a fixed gap is that wide on the page, and the key object stays put', async ({ page }) => {
    await load(page, 'translate(20 10) scale(2 0.5)', SHAPES)
    const before = await boxes(page)
    await run(page, { context: 'grp', list: ['a', 'b', 'c'] }, { type: 'dh', key: 'b', options: { spacing: 12 } })
    const [a, b, c] = await boxes(page)
    expect(b.l).toBeCloseTo(before[1].l, 1)
    expect(b.l - a.r).toBeCloseTo(12, 1)
    expect(c.l - b.r).toBeCloseTo(12, 1)
  })

  test('an alignment box and the geometric bounds setting are measured on the page too', async ({ page }) => {
    await load(page, 'rotate(90 200 200)', `<g id="desk"><rect id="top" x="100" y="100" width="80" height="20" stroke="#000" stroke-width="8" se:align-box="true" xmlns:se="http://svg-edit.googlecode.com"/>
      <rect x="60" y="60" width="200" height="20"/></g><rect id="o" x="220" y="200" width="40" height="30" stroke="#000" stroke-width="8"/>`)
    await page.evaluate(() => window.svgEditor.setConfig({ alignBounds: 'geometric' }))
    const bounds = await page.evaluate(() => window.svgEditor.svgCanvas.snap.settings().bounds)
    await run(page, { context: 'grp', list: ['desk', 'o'] }, { type: 't' })
    const [top, o] = await boxes(page, ['top', 'o'])
    expect(bounds).toBe('geometric')
    expect(o.t).toBeCloseTo(top.t, 0)
  })

  test('a layer with its own transform: page means the page', async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer" transform="translate(30 40)"><title>L</title>${SHAPES}</g></svg>`)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('a')], true)
      c.alignSelectedElements('l', 'page')
    })
    const left = await page.evaluate(() => {
      const el = document.getElementById('a')
      const layer = el.closest('g.layer')
      return el.getBBox().x + (el.transform.baseVal.consolidate()?.matrix.e ?? 0) + (layer.transform.baseVal.consolidate()?.matrix.e ?? 0)
    })
    expect(left).toBeCloseTo(0, 1)
  })
})
