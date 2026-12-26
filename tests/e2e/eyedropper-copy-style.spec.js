import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The eyedropper's "Apply style" actions on the real editor: gradient reference shared,
// shadow rebuilt as the target's own <filter>, one undo step, and (via the automatic
// checkDrawing afterEach) no dangling references afterwards.
test.describe('Eyedropper copy style', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="grad1"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>
      </defs>
      <g class="layer">
        <title>Layer 1</title>
        <rect id="src" x="40" y="40" width="120" height="80" fill="url(#grad1)" stroke="#00aa00" stroke-width="5" stroke-dasharray="8 4" opacity="0.8"/>
        <rect id="dst" x="300" y="40" width="120" height="80" fill="#cccccc"/>
      </g>
    </svg>`)
    await page.evaluate(() => {
      const src = document.getElementById('src')
      window.svgEditor.shadowApi.apply(src, { angle: 135, length: 8, blur: 4, opacity: 0.6, color: '#000000' })
    })
  })

  const pickAndChoose = async (page, clickAt, action) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_eyedropper'))
    await page.evaluate((p) => window.svgEditor.automation.pointer([{ kind: 'click', ...p }]), clickAt)
    await page.evaluate((a) => {
      document.querySelector('se-eyedropper-menu').shadowRoot.querySelector(`a[data-action="${a}"]`).click()
    }, action)
  }
  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const attrs = (page, id) => page.evaluate((i) => {
    const el = document.getElementById(i)
    return Object.fromEntries(['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'filter'].map((a) => [a, el.getAttribute(a)]))
  }, id)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())

  test('Apply style to selection copies the look, gives the target its own filter, in one undo step', async ({ page }) => {
    await select(page, 'dst')
    const before = await undoSize(page)
    await pickAndChoose(page, { x: 100, y: 80 }, 'styleToSelection')
    const src = await attrs(page, 'src')
    const dst = await attrs(page, 'dst')
    expect(dst).toMatchObject({ fill: 'url(#grad1)', stroke: '#00aa00', 'stroke-width': '5', 'stroke-dasharray': '8 4', opacity: '0.8' })
    expect(dst.filter).toMatch(/^url\(#.+\)$/)
    expect(dst.filter).not.toBe(src.filter)
    expect(await page.locator(`filter[id="${dst.filter.slice(5, -1)}"]`).count()).toBe(1)
    expect(await undoSize(page)).toBe(before + 1)

    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await attrs(page, 'dst')).toMatchObject({ fill: '#cccccc', stroke: null, filter: null })
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect((await attrs(page, 'dst')).stroke).toBe('#00aa00')
  })

  test('Apply selection\'s style to this restyles the clicked shape from the selection', async ({ page }) => {
    await select(page, 'src')
    await pickAndChoose(page, { x: 360, y: 80 }, 'styleFromSelection')
    expect(await attrs(page, 'dst')).toMatchObject({ fill: 'url(#grad1)', stroke: '#00aa00', opacity: '0.8' })
    expect(await attrs(page, 'src')).toMatchObject({ fill: 'url(#grad1)' })
  })

  test('the style rows are greyed out with nothing else selected', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await page.evaluate(() => window.svgEditor.commands.run('tool_eyedropper'))
    await page.evaluate((p) => window.svgEditor.automation.pointer([{ kind: 'click', ...p }]), { x: 100, y: 80 })
    const disabled = await page.evaluate(() => [...document.querySelector('se-eyedropper-menu').shadowRoot.querySelectorAll('li.disabled a')].map((a) => a.dataset.action))
    expect(disabled).toEqual(['styleToSelection', 'styleFromSelection'])
  })

  const load = (page, body) => setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
    <g class="layer"><title>Layer 1</title>${body}</g></svg>`)

  test('a multi-line text clicked on one of its rows gives and takes the text\'s style', async ({ page }) => {
    await load(page, `<text id="t" x="50" y="100" font-size="40" fill="#ff0000" xml:space="preserve"><tspan x="50" y="100">HELLOWORLD</tspan><tspan x="50" y="148">SECONDLINE</tspan></text>
      <rect id="dst" x="300" y="300" width="80" height="50" fill="#00ff00"/>`)
    await select(page, 'dst')
    await pickAndChoose(page, { x: 100, y: 90 }, 'styleToSelection')
    expect((await attrs(page, 'dst')).fill).toBe('#ff0000')
    await page.evaluate(() => document.getElementById('dst').setAttribute('fill', '#00ff00'))
    await select(page, 'dst')
    await pickAndChoose(page, { x: 100, y: 90 }, 'styleFromSelection')
    expect((await attrs(page, 't')).fill).toBe('#00ff00')
    expect(await page.evaluate(() => document.querySelectorAll('#t tspan[fill]').length)).toBe(0)
  })

  test('a new font size lays the rows and the area box of a text target out again', async ({ page }) => {
    await load(page, `<text id="big" x="50" y="60" font-size="60" fill="#000000">BIG</text>
      <text id="multi" x="50" y="200" font-size="16" xml:space="preserve"><tspan x="50" y="200">one</tspan><tspan x="50" y="219.2">two</tspan></text>`)
    await select(page, 'multi')
    await pickAndChoose(page, { x: 80, y: 45 }, 'styleToSelection')
    const gap = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#multi > tspan')]
      return Number(rows[1].getAttribute('y')) - Number(rows[0].getAttribute('y'))
    })
    expect(gap).toBeGreaterThanOrEqual(60)
  })

  /** Pick, then check the copy is one undo step that puts `id`'s object back exactly (and redo brings it forward). */
  const pickUndoably = async (page, clickAt, action, id) => {
    const markup = () => page.evaluate((i) => document.getElementById(i).closest('.layer > *').outerHTML, id)
    const [before, steps] = [await markup(), await undoSize(page)]
    await pickAndChoose(page, clickAt, action)
    const after = await markup()
    expect(await undoSize(page)).toBe(steps + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await markup()).toBe(before)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    expect(await markup()).toBe(after)
  }

  test('an area text keeps the top of its box and wraps again in the new size', async ({ page }) => {
    await load(page, `<text id="big" x="50" y="60" font-size="40" fill="#000000">BIG</text>
      <text id="area" x="50" y="250" font-size="16" fill="#000000">alpha beta gamma delta</text>`)
    await select(page, 'area')
    await page.evaluate(() => window.svgEditor.commands.run('tool_text_area'))
    const read = () => page.evaluate(() => {
      const el = document.getElementById('area')
      return { top: Number(el.querySelector('tspan').getAttribute('y')) - 0.8 * Number(el.getAttribute('font-size')), rows: el.children.length }
    })
    const before = await read()
    await pickUndoably(page, { x: 80, y: 45 }, 'styleToSelection', 'area')
    const after = await read()
    expect(after.top).toBeCloseTo(before.top, 1)
    expect(after.rows).toBeGreaterThan(before.rows)
  })

  test('a layered object given a plain look loses its extra layers, and its base takes the paint', async ({ page }) => {
    await load(page, `<rect id="src" x="40" y="40" width="120" height="80" fill="#ff0000"/>
      <rect id="dst" x="300" y="40" width="120" height="80" fill="#0000ff"/>`)
    await select(page, 'dst')
    await page.evaluate(() => window.svgEditor.svgCanvas.paintLayers.add({ kind: 'stroke', paint: '#ffff00', width: 12 }))
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('dst').parentNode], true))
    await pickUndoably(page, { x: 100, y: 80 }, 'styleToSelection', 'dst')
    expect((await attrs(page, 'dst')).fill).toBe('#ff0000')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.paintLayers.rows(document.getElementById('dst')).filter((r) => r.role === 'layer'))).toEqual([])
  })

  test('a fitted dash follows the source: a fitted source fits the target, a solid one unfits it', async ({ page }) => {
    await load(page, `<rect id="src" x="40" y="40" width="120" height="80" fill="none" stroke="#000000" stroke-width="2"/>
      <rect id="dst" x="300" y="40" width="120" height="80" fill="none" stroke="#000000" stroke-width="2" stroke-dasharray="10 6"/>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.setDashFit(true, [document.getElementById('dst')]))
    const dash = () => page.evaluate(() => ['se:dash-fit', 'stroke-dasharray', 'stroke-dashoffset'].map((a) => document.getElementById('dst').getAttribute(a)))
    await select(page, 'dst')
    await pickUndoably(page, { x: 40, y: 80 }, 'styleToSelection', 'dst')
    expect(await dash()).toEqual([null, null, null])
    await page.evaluate(() => {
      const src = document.getElementById('src')
      src.setAttribute('stroke-dasharray', '7 3')
      window.svgEditor.svgCanvas.setDashFit(true, [src])
    })
    await select(page, 'dst')
    await pickUndoably(page, { x: 40, y: 80 }, 'styleToSelection', 'dst')
    expect((await dash())[0]).toBe('7,3')
  })

  test('Copy style takes the whole appearance: paint layers, stroke alignment and palette links', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const src = document.getElementById('src')
      src.setAttributeNS('http://svg-edit.googlecode.com', 'se:fill-swatch', 'p1')
      c.selectOnly([src], true)
      c.paintLayers.setBaseStroke({ align: 'inside' })
      c.paintLayers.add({ kind: 'stroke', paint: '#ff00ff', width: 3 })
    })
    const stack = (id) => page.evaluate((i) => {
      const c = window.svgEditor.svgCanvas
      return c.paintLayers.rows(document.getElementById(i)).map(({ role, paint, width, align }) => ({ role, paint, width, align }))
    }, id)
    await select(page, 'dst')
    const before = await undoSize(page)
    await pickAndChoose(page, { x: 100, y: 80 }, 'styleToSelection')
    expect(await stack('dst')).toEqual(await stack('src'))
    expect(await page.evaluate(() => document.getElementById('dst').getAttribute('se:fill-swatch'))).toBe('p1')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].contains(document.getElementById('dst')))).toBe(true)
    expect(await undoSize(page)).toBe(before + 1)

    // and back: a plain source takes the layers and the link away
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'plain', x: 40, y: 300, width: 100, height: 60, fill: '#123456' } })
      c.selectOnly([document.getElementById('dst').parentElement], true)
    })
    await pickAndChoose(page, { x: 90, y: 330 }, 'styleToSelection')
    expect((await stack('dst')).filter((r) => r.role === 'layer')).toEqual([])
    expect(await page.evaluate(() => document.getElementById('dst').getAttribute('se:fill-swatch'))).toBeNull()
  })
})
