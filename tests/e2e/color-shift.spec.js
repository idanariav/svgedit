import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Color Shift (ext-color-shift): the Transparency input shifts the *effective* opacity of every shape in the
// selection, including what a shape inherits from its group, as one undo step per commit.
test.describe('Color Shift transparency', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <g id="tree">
          <g id="trunk" fill-opacity="0.5" stroke-opacity="0.5">
            <rect id="t1" x="20" y="20" width="40" height="80" fill="#8d5b4c" stroke="#000000"/>
            <rect id="t2" x="70" y="20" width="40" height="80" fill="#8d5b4c" stroke="#000000"/>
          </g>
          <rect id="own" x="120" y="20" width="40" height="80" fill="#12b981" fill-opacity="0.5" stroke="#000000"/>
          <rect id="plain" x="170" y="20" width="40" height="80" fill="#12b981" stroke="#000000"/>
        </g>
      </g>
    </svg>`)
  })

  const select = (page, ...ids) => page.evaluate((list) => window.svgEditor.svgCanvas.selectOnly(list.map((i) => document.getElementById(i)), true), ids)
  const setT = (page, v) => page.evaluate((val) => {
    const t = document.getElementById('color_shift_t')
    t.value = val
    t.dispatchEvent(new Event('change'))
  }, v)
  const effective = (page, ...ids) => page.evaluate((list) => Object.fromEntries(list.map((i) => {
    const cs = getComputedStyle(document.getElementById(i))
    return [i, [Number(cs.fillOpacity), Number(cs.strokeOpacity)]]
  })), ids)
  const attrs = (page, ...ids) => page.evaluate((list) => Object.fromEntries(list.map((i) => {
    const el = document.getElementById(i)
    return [i, [el.getAttribute('fill-opacity'), el.getAttribute('stroke-opacity')]]
  })), ids)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())

  test('more transparency makes every shape more transparent, inherited opacity included', async ({ page }) => {
    await select(page, 'tree')
    const before = await undoSize(page)
    await setT(page, 10)
    expect(await effective(page, 't1', 't2', 'own', 'plain')).toEqual({
      t1: [0.4, 0.4], t2: [0.4, 0.4], own: [0.4, 0.9], plain: [0.9, 0.9]
    })
    expect(await undoSize(page)).toBe(before + 1)
  })

  test('less transparency reaching the inherited value drops the shape\'s own attribute', async ({ page }) => {
    await select(page, 'tree')
    await setT(page, 10)
    await setT(page, 0)
    // back to the drawing as it was: the trunk inherits from its group again
    expect(await attrs(page, 't1', 'own', 'plain')).toEqual({
      t1: [null, null], own: ['0.5', null], plain: [null, null]
    })
    await setT(page, -60)
    expect(await effective(page, 't1', 'own', 'plain')).toEqual({ t1: [1, 1], own: [1, 1], plain: [1, 1] })
  })

  const setO = (page, v) => page.evaluate((val) => {
    const o = document.getElementById('color_shift_o')
    o.value = val
    o.dispatchEvent(new Event('change'))
  }, v)
  const shownO = (page) => page.evaluate(() => Number(document.getElementById('color_shift_o').value))

  test('Set opacity gives every shape in the selection, inside groups too, one opacity in one undo step', async ({ page }) => {
    await select(page, 'tree')
    expect(await shownO(page)).toBe(50) // the first shape's effective fill opacity
    const before = await undoSize(page)
    await setO(page, 55)
    expect(await effective(page, 't1', 't2', 'own', 'plain')).toEqual({
      t1: [0.55, 0.55], t2: [0.55, 0.55], own: [0.55, 0.55], plain: [0.55, 0.55]
    })
    expect(await undoSize(page)).toBe(before + 1)
    // the value the trunk inherits needs no attribute of its own
    await setO(page, 50)
    expect(await attrs(page, 't1', 'own', 'plain')).toEqual({ t1: [null, null], own: ['0.5', '0.5'], plain: ['0.5', '0.5'] })
  })

  test('a Transparency shift after Set opacity starts from the set value', async ({ page }) => {
    await select(page, 'tree')
    await setO(page, 80)
    await setT(page, 10)
    expect(await effective(page, 't1', 'plain')).toEqual({ t1: [0.7, 0.7], plain: [0.7, 0.7] })
    expect(await shownO(page)).toBe(70)
  })

  test('Set opacity honours the Fill / Stroke toggles', async ({ page }) => {
    await select(page, 'plain')
    await page.evaluate(() => document.getElementById('color_shift_stroke').click())
    await setO(page, 30)
    expect(await effective(page, 'plain')).toEqual({ plain: [0.3, 1] })
  })

  test('undo restores the drawing exactly', async ({ page }) => {
    await select(page, 'tree')
    const html = await page.evaluate(() => document.getElementById('tree').outerHTML)
    await setT(page, 30)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.getElementById('tree').outerHTML)).toBe(html)
  })

  test('after an undo the inputs no longer show the shift that was taken back, and a redo shows it again', async ({ page }) => {
    const shown = () => page.evaluate(() => Number(document.getElementById('color_shift_t').value))
    await select(page, 'plain')
    await setT(page, 30)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await select(page, 'plain')
    expect(await shown()).toBe(0)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    await select(page, 'plain')
    expect(await shown()).toBe(30)
    await setT(page, 0)
    expect(await attrs(page, 'plain')).toEqual({ plain: [null, null] })
  })
})

// Color Shift rewrites a paint only when its colour changes, shifts the colour a shape actually shows (inherited from its
// group included) and keeps the paint's own alpha.
test.describe('Color Shift paints', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <g id="reds" fill="#ff0000" stroke="#00ff00">
          <rect id="child" x="20" y="20" width="40" height="40"/>
        </g>
        <rect id="glass" x="80" y="20" width="40" height="40" fill="rgba(255, 0, 0, 0.5)" stroke="#0000ff80"/>
        <rect id="named" x="140" y="20" width="40" height="40" fill="red"/>
      </g>
    </svg>`)
  })

  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const set = (page, key, v) => page.evaluate(([k, val]) => {
    const input = document.getElementById(`color_shift_${k}`)
    input.value = val
    input.dispatchEvent(new Event('change'))
  }, [key, v])
  const paints = (page, id) => page.evaluate((i) => {
    const el = document.getElementById(i)
    return [el.getAttribute('fill'), el.getAttribute('stroke')]
  }, id)

  test('a shape that inherits its paint is shifted from the inherited colour, not from black', async ({ page }) => {
    await select(page, 'reds')
    await set(page, 't', 20)
    expect(await paints(page, 'child')).toEqual([null, null])
    await set(page, 't', 0)
    await set(page, 'h', 120)
    expect(await paints(page, 'child')).toEqual(['#00ff00', '#0000ff'])
    await set(page, 'h', 0)
    expect(await paints(page, 'child')).toEqual([null, null])
  })

  test('Set opacity reaches an inherited stroke and leaves an inherited `none` fill alone', async ({ page }) => {
    await page.evaluate(() => document.getElementById('reds').setAttribute('fill', 'none'))
    await select(page, 'reds')
    await set(page, 'o', 50)
    expect(await page.evaluate(() => {
      const el = document.getElementById('child')
      return [el.getAttribute('fill-opacity'), el.getAttribute('stroke-opacity')]
    })).toEqual([null, '0.5'])
  })

  test('a hue shift keeps the alpha of the paint', async ({ page }) => {
    await select(page, 'glass')
    await set(page, 'h', 120)
    expect(await paints(page, 'glass')).toEqual(['#00ff0080', '#ff000080'])
  })

  test('a paint whose colour does not change keeps its spelling, and Reset restores it', async ({ page }) => {
    await select(page, 'glass')
    await set(page, 't', 10)
    expect(await paints(page, 'glass')).toEqual(['rgba(255, 0, 0, 0.5)', '#0000ff80'])
    await select(page, 'named')
    await set(page, 'h', 120)
    expect(await paints(page, 'named')).toEqual(['#00ff00', null])
    await page.evaluate(() => document.getElementById('color_shift_reset').click())
    expect(await paints(page, 'named')).toEqual(['red', null])
  })
})
