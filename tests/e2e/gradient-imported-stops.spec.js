import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A gradient from another program spells its stops in any way SVG allows. Editing it in the colour dialog must keep what it draws.

const STOPS = {
  'named colours and percent offsets': '<stop offset="0%" stop-color="white"/><stop offset="50%" stop-color="blue"/><stop offset="100%" stop-color="black"/>',
  'short hex': '<stop offset="0" stop-color="#f00"/><stop offset="1" style="stop-color:#0f0;stop-opacity:50%"/>',
  'rgb() and alpha in the colour': '<stop offset="0" stop-color="rgb(255, 128, 0)"/><stop offset="1" stop-color="rgba(0, 0, 255, 0.4)"/>'
}

/** What each stop of the shape's fill draws with, as the browser computes it. */
const drawn = (page) => page.evaluate(() => {
  const id = /url\(#(.+?)\)/.exec(document.getElementById('r1').getAttribute('fill'))[1]
  return [...document.getElementById(id).querySelectorAll('stop')].map((s) => {
    const style = getComputedStyle(s)
    const [r, g, b, a = 1] = style.stopColor.match(/[\d.]+/g).map(Number)
    return { offset: s.offset.baseVal, rgb: [r, g, b].join(), alpha: Math.round(a * parseFloat(style.stopOpacity) * 100) }
  })
})

for (const [name, stops] of Object.entries(STOPS)) {
  test(`changing the spread keeps the stops of a loaded gradient: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate((s) => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor').classList.remove('ui-tablet')
      const c = window.svgEditor.svgCanvas
      c.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><linearGradient id="g">${s}</linearGradient></defs><g class="layer"><title>Layer 1</title><rect id="r1" x="100" y="100" width="100" height="80" fill="url(#g)"/></g></svg>`)
      c.selectOnly([document.getElementById('r1')], true)
    }, stops)
    await page.waitForTimeout(300)
    const before = await drawn(page)

    await page.locator('#fill_color').click()
    await page.locator('se-color-dialog .cp-body-slot select').selectOption('reflect')
    await page.locator('se-color-dialog .cp-btn-primary').click()
    await expect(page.locator('se-color-dialog')).toHaveCount(0)

    expect(await drawn(page)).toEqual(before)
  })
}

for (const [fill, hex] of [['#f00', 'ff0000'], ['red', 'ff0000'], ['rgb(0, 128, 255)', '0080ff'], ['#00ff0080', '00ff00']]) {
  test(`the dialog opens on the colour a shape filled with ${fill} shows`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate((f) => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor').classList.remove('ui-tablet')
      const c = window.svgEditor.svgCanvas
      c.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><g class="layer"><title>Layer 1</title><rect id="r1" x="100" y="100" width="100" height="80" fill="${f}"/></g></svg>`)
      c.selectOnly([document.getElementById('r1')], true)
    }, fill)
    await page.waitForTimeout(300)
    await page.locator('#fill_color').click()
    await page.waitForSelector('se-color-dialog', { state: 'attached' })
    const state = await page.evaluate(() => {
      const s = document.querySelector('se-color-dialog')._currentPanel.getPaintState()
      return { hex: s.solidColor || s.hex }
    })
    expect(state.hex.toLowerCase()).toBe(hex)
  })
}
