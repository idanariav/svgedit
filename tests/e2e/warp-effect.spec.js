import { test, expect } from './fixtures.js'
import { openPanel, setSvgSource, visitAndApproveStorage } from './helpers.js'

const addWarp = async (page) => {
  await openPanel(page, 'effects')
  await page.evaluate(() => {
    const add = document.querySelector('#ext-live-effects-add')
    add.value = 'warp'
    add.dispatchEvent(new Event('change'))
  })
  await page.locator('.ext-live-effects-btn-primary').click()
}

// Warp through the Effects panel: a new warp takes the current map (version 1), a saved one keeps the map it was made with.
test.describe('Warp effect', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <rect id="banner" x="100" y="200" width="400" height="40" fill="#1e3a8a"/>
      </g>
    </svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('banner')], true))
  })

  const banner = (page) => page.evaluate(() => {
    const el = document.getElementById('banner')
    const box = el.getBBox()
    return { fx: el.getAttribute('se:fx'), d: el.getAttribute('d'), height: box.height }
  })

  test('a new Arc on a wide banner bends it, and the effect survives a reselect', async ({ page }) => {
    await addWarp(page)
    const made = await banner(page)
    expect(made.fx).toContain('version=1')
    expect(made.height).toBeGreaterThan(80) // bend 50%: a real arc, not the 40 px box
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.clearSelection()
      c.selectOnly([document.getElementById('banner')], true)
    })
    expect((await banner(page)).fx).toBe(made.fx)
  })

  test('a new warp keeps its version through a move and undoes in one step per change', async ({ page }) => {
    await addWarp(page)
    const made = await banner(page)
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.setMode('select')
      window.svgEditor.automation.pointer([{ kind: 'drag', x: 300, y: 196, to: { x: 340, y: 236 }, steps: 8 }])
    })
    const moved = await banner(page)
    expect(moved.d).not.toBe(made.d)
    expect(moved.fx).toBe(made.fx)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.undoMgr.undo()
      c.undoMgr.undo()
    })
    expect(await page.evaluate(() => document.getElementById('banner').tagName)).toBe('rect')
  })

  // The first map, as every drawing saved before versions holds it: Arc 100% on a 400 x 40 box.
  test('a saved warp without a version keeps its effect and its shape', async ({ page }) => {
    const saved = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.applyLiveEffects([{ name: 'warp', params: { style: 'arc', bend: 100, version: 0 } }])
      return { fx: document.getElementById('banner').getAttribute('se:fx'), svg: c.getSvgString() }
    })
    expect(saved.fx).toBe('warp(style=arc,bend=100,horizontal=0,vertical=0,orientation=horizontal)')
    await setSvgSource(page, saved.svg)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('banner')], true))
    const after = await banner(page)
    expect(after.fx).toBe(saved.fx)
    expect(after.height).toBeCloseTo(40, 0)
  })
})

// The Distort editor is not modal: the object can still be moved, turned or repainted while it is open, and what is on
// screen has to be what Apply then writes.
test.describe('Warp preview while the object changes', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <rect id="banner" x="100" y="200" width="400" height="40" fill="#1e3a8a"/>
      </g>
    </svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('banner')], true))
    await openPanel(page, 'effects')
    await page.evaluate(() => {
      const add = document.querySelector('#ext-live-effects-add')
      add.value = 'warp'
      add.dispatchEvent(new Event('change'))
    })
  })

  const LOOK = ['d', 'transform', 'fill', 'stroke', 'stroke-width', 'opacity']
  const look = (page, selector) => page.evaluate(([sel, names]) => {
    const el = document.querySelector(sel)
    return Object.fromEntries(names.map((name) => [name, el.getAttribute(name)]))
  }, [selector, LOOK])
  const preview = (page) => look(page, '#svgcontent path[data-se-ephemeral]')

  const changes = {
    dragged: (page) => page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 300, y: 220, to: { x: 340, y: 300 }, steps: 6 }])),
    nudged: (page) => page.keyboard.press('ArrowDown'),
    turned: (page) => page.evaluate(() => window.svgEditor.svgCanvas.setRotationAngle(30)),
    repainted: (page) => page.evaluate(() => {
      window.svgEditor.svgCanvas.setColor('fill', '#00ff00')
      window.svgEditor.svgCanvas.setStrokeWidth(9)
    })
  }

  for (const [name, change] of Object.entries(changes)) {
    test(`the preview of a ${name} object shows what Apply writes`, async ({ page }) => {
      const opened = await preview(page)
      await change(page)
      await expect.poll(() => preview(page)).not.toEqual(opened)
      const shown = await preview(page)
      await page.locator('.ext-live-effects-btn-primary').click()
      expect(await look(page, '#banner')).toEqual(shown)
      await expect(page.locator('#svgcontent [data-se-ephemeral]')).toHaveCount(0)
    })
  }

  // An effect written by something else while the editor is open (the Distort tool, undo) makes the editor's copy stale
  test('the editor closes when the effects are rewritten under it', async ({ page }) => {
    await page.locator('.ext-live-effects-btn-primary').click()
    await page.locator('.ext-live-effects-icon-btn').first().click()
    // as a tool does: inside its own step, without re-selecting
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.transact('Distort', () => c.applyLiveEffectsTo(document.getElementById('banner'), [{ name: 'warp', params: { style: 'flag', bend: 20 } }]))
    })
    await expect(page.locator('#ext-live-effects-editor')).toBeHidden()
    await expect(page.locator('#svgcontent [data-se-ephemeral]')).toHaveCount(0)
  })

  test('a resize drag shows the arc the release writes', async ({ page }) => {
    await addWarp(page)
    const grip = await page.locator('#selectorGrip_resize_s').boundingBox()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 80, { steps: 6 })
    // what is painted mid-drag: the stand-in, the shape itself being hidden
    const during = await page.evaluate(() => {
      const el = document.getElementById('banner')
      const shown = el.nextElementSibling
      return { hidden: getComputedStyle(el).opacity, height: shown?.getBoundingClientRect().height }
    })
    await page.mouse.up()
    const after = await page.evaluate(() => document.getElementById('banner').getBoundingClientRect().height)
    expect(during.hidden).toBe('0')
    expect(Math.abs(during.height - after)).toBeLessThan(2)
  })
})
