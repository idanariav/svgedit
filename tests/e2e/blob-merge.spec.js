import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The Blob Brush's merge grows the shape it is painted over and takes nothing away from the drawing.
test.describe('Blob Brush merge', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
    })
  })

  const RED = '#ff0000'
  const box = (id, x, extra = '') => `<path id="${id}" d="M${x},180 L${x + 100},180 L${x + 100},230 L${x},230 Z" fill="${RED}" ${extra}/>`
  const load = (page, body, defs = '') => setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
    ${defs}<g class="layer"><title>Layer 1</title>${body}</g></svg>`)
  /** One stroke of the Blob Brush, from (x, 205) to (x2, 205). */
  const paint = (page, x = 180, x2 = 300) => page.evaluate(async ([a, b, colour]) => {
    window.svgEditor.svgCanvas.setColor('stroke', colour)
    await window.svgEditor.commands.run('tool_blobbrush')
    window.svgEditor.automation.pointer([{ kind: 'drag', x: a, y: 205, to: { x: b, y: 205 } }])
  }, [x, x2, RED])
  /** The layer's objects, in stacking order. */
  const objects = (page) => page.evaluate(() => [...document.querySelectorAll('#svgcontent .layer > :not(title)')].map((el) => ({
    id: el.id,
    tag: el.tagName,
    attrs: Object.fromEntries([...el.attributes].map((a) => [a.name, a.value])),
    width: Math.round(el.getBBox().width),
    title: el.querySelector('title')?.textContent ?? null
  })))

  test('the painted shape grows and keeps its id, name, class, blend and filter', async ({ page }) => {
    await load(page, `<path id="t" class="roof" style="mix-blend-mode: multiply" filter="url(#f)" fill="${RED}" d="M100,180 L200,180 L200,230 L100,230 Z"><title>Roof</title></path>`,
      '<defs><filter id="f"><feGaussianBlur stdDeviation="1"/></filter></defs>')
    const before = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    await paint(page)
    const [grown, ...others] = await objects(page)
    expect(others).toEqual([])
    expect(grown).toMatchObject({ id: 't', title: 'Roof', attrs: { class: 'roof', filter: 'url(#f)', style: 'mix-blend-mode: multiply' } })
    expect(grown.width).toBeGreaterThanOrEqual(200)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id))).toEqual(['t'])
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())).toBe(before)
  })

  test('a drop shadow grows with its shape, region and all', async ({ page }) => {
    await load(page, box('t', 100))
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.querySelector('#svgcontent #t')], true)
    })
    await page.evaluate(() => window.svgEditor.$id('shadow_enabled').click())
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await paint(page)
    const region = await page.evaluate(() => {
      const el = document.querySelector('#svgcontent #t')
      const filter = document.querySelector('#svgcontent ' + el.getAttribute('filter').slice(4, -1))
      return { right: Number(filter.getAttribute('x')) + Number(filter.getAttribute('width')), shape: el.getBBox().x + el.getBBox().width }
    })
    expect(await objects(page)).toHaveLength(1)
    expect(region.right).toBeGreaterThan(region.shape)
  })

  for (const [what, attr, def] of [
    ['clipped', 'clip-path="url(#c)"', '<clipPath id="c"><rect x="100" y="180" width="40" height="50"/></clipPath>'],
    ['masked', 'mask="url(#m)"', '<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="640" height="480"><rect x="100" y="180" width="40" height="50" fill="white"/></mask>']
  ]) {
    test(`a ${what} shape is left as it is and the blob is its own shape`, async ({ page }) => {
      await load(page, box('t', 100, attr), `<defs>${def}</defs>`)
      const [shape] = await objects(page)
      await paint(page)
      const after = await objects(page)
      expect(after).toHaveLength(2)
      expect(after[0].attrs).toEqual(shape.attrs)
    })
  }

  test('art lying over the stroke keeps the blob on top, and the shape below where it was', async ({ page }) => {
    await load(page, `${box('t', 100)}<rect id="above" x="190" y="170" width="30" height="80" fill="#0000ff"/>`)
    await paint(page)
    const after = await objects(page)
    expect(after.map((o) => o.tag)).toEqual(['path', 'rect', 'path'])
    expect(after[0].width).toBe(100)
  })

  test('art over the shape but away from the stroke does not stop the merge or move the shape', async ({ page }) => {
    await load(page, `${box('t', 100)}<rect id="above" x="100" y="170" width="30" height="80" fill="#0000ff"/>`)
    await paint(page)
    expect((await objects(page)).map((o) => o.id)).toEqual(['t', 'above'])
  })

  test('a path with text on it is not grown', async ({ page }) => {
    await load(page, `${box('t', 100)}<text id="tx" font-size="12"><textPath href="#t">hello</textPath></text>`)
    await paint(page)
    const after = await objects(page)
    expect(after.map((o) => o.tag)).toEqual(['path', 'text', 'path'])
    expect(await page.evaluate(() => document.querySelector('#svgcontent textPath')?.textContent)).toBe('hello')
  })

  test('a blob across two shapes joins them into the front one; a named-by-clone one stays', async ({ page }) => {
    await load(page, box('a', 100) + box('b', 260))
    await paint(page, 180, 280)
    expect((await objects(page)).map((o) => o.id)).toEqual(['b'])

    await load(page, `${box('a', 100)}${box('b', 260)}<use id="u" href="#a" y="150"/>`)
    await paint(page, 180, 280)
    expect((await objects(page)).map((o) => o.id)).toEqual(['a', 'b', 'u'])
  })

  test('shapes with another colour between them are not merged across it', async ({ page }) => {
    await load(page, `${box('a', 100)}<rect id="mid" x="230" y="300" width="20" height="20" fill="#0000ff"/>${box('b', 260)}`)
    await paint(page, 180, 280)
    expect((await objects(page)).map((o) => o.id)).toEqual(['a', 'mid', 'b'])
  })

  test('inside a turned group the shape grows under the stroke, and undo and redo are one step', async ({ page }) => {
    await load(page, `<g id="g" transform="rotate(30 150 205)">${box('t', 100)}</g>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.setContext(document.querySelector('#svgcontent #g')))
    const state = () => page.evaluate(() => document.querySelector('#svgcontent #g').innerHTML)
    const before = await state()
    await paint(page, 150, 300)
    const after = await state()
    const hit = await page.evaluate(() => {
      const path = document.querySelector('#svgcontent #g > path')
      // where the stroke ended, document (300, 205), in the group's frame
      const inv = path.parentElement.transform.baseVal.consolidate().matrix.inverse()
      const at = new DOMPoint(298, 205).matrixTransform(inv)
      return { count: path.parentElement.children.length, filled: path.isPointInFill(at) }
    })
    expect(hit).toEqual({ count: 1, filled: true })
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await state()).toBe(before)
    await page.evaluate(() => window.svgEditor.commands.run('tool_redo'))
    expect(await state()).toBe(after)
  })

  test('the hole of an even-odd shape stays a hole', async ({ page }) => {
    await load(page, `<path id="t" fill="${RED}" fill-rule="evenodd" d="M100,150 L200,150 L200,260 L100,260 Z M130,190 L170,190 L170,220 L130,220 Z"/>`)
    await paint(page)
    const filled = await page.evaluate(() => {
      const path = document.querySelector('#svgcontent #t')
      return [[150, 205], [110, 205], [280, 205]].map(([x, y]) => path.isPointInFill(new DOMPoint(x, y)))
    })
    expect(filled).toEqual([false, true, true])
    expect(await objects(page)).toHaveLength(1)
  })

  test('a mirrored twin is not painted into (it is rebuilt from its source), and the source grows its twin', async ({ page }) => {
    await load(page, box('t', 100))
    await page.evaluate(async () => {
      window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent #t')], true)
      await window.svgEditor.commands.run('tool_mirror_copy')
      window.svgEditor.svgCanvas.clearSelection()
    })
    const [, twin] = await objects(page)
    // the twin covers x 440-540 of the 640 wide page
    await paint(page, 520, 600)
    let after = await objects(page)
    expect(after).toHaveLength(3)
    expect(after[1].attrs.d).toBe(twin.attrs.d)

    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await paint(page)
    after = await objects(page)
    expect(after).toHaveLength(3)
    expect(after.find((o) => o.id === 't').width).toBeGreaterThanOrEqual(200)
    await expect.poll(async () => (await objects(page)).find((o) => o.id === twin.id).width).toBeGreaterThanOrEqual(200)
  })

  test('with the tool locked, a selected shape that was taken in leaves the selection to the grown one', async ({ page }) => {
    await load(page, box('a', 100) + box('b', 260))
    await page.evaluate(async () => {
      const e = window.svgEditor
      e.svgCanvas.setColor('stroke', '#ff0000')
      e.svgCanvas.selectOnly([...document.querySelectorAll('#svgcontent .layer > path')], true)
      await e.commands.run('tool_blobbrush')
      e.leftPanel.lockTool(e.$id('tool_blobbrush'))
    })
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 180, y: 205, to: { x: 280, y: 205 } }]))
    expect((await objects(page)).map((o) => o.id)).toEqual(['b'])
    expect(await page.evaluate(() => [window.svgEditor.svgCanvas.getMode(),
      window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id)])).toEqual(['blobbrush', ['b']])
  })
})
