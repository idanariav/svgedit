import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The rulers read the view: a tick's place on screen is the document position it names, whatever the scroll, zoom,
// padding of the work area or theme. Measured on the painted pixels and the real screen position of the page.
test.describe('Rulers', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      const e = window.svgEditor
      e.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
  })

  /** what Editor Preferences does when the rulers are switched */
  const showRulers = (page, on = true, baseunit = 'px') => page.evaluate(([showrulers, unit]) =>
    window.svgEditor.mainMenu.savePreferences({ detail: { showrulers, baseunit: unit, scrubfields: false } }), [on, baseunit])

  const setZoom = (page, zoom) => page.evaluate((z) => {
    const e = window.svgEditor
    e.svgCanvas.setZoom(z)
    e.updateCanvas(true)
  }, zoom)

  const nextFrames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

  /** where each full-height tick is painted, as the document coordinate under it */
  const ticks = (page, axis) => page.evaluate((a) => {
    const isX = a === 'x'
    const f = window.svgEditor.automation.frame()
    const origin = isX ? f.rootLeft + f.contentX : f.rootTop + f.contentY
    const strip = document.querySelector('#ruler_' + a).getBoundingClientRect()
    const found = []
    for (const canvas of document.querySelectorAll(`#ruler_${a} canvas`)) {
      const box = canvas.getBoundingClientRect()
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      const alpha = (x, y) => data[(y * canvas.width + x) * 4 + 3]
      for (let i = 0; i < (isX ? canvas.width : canvas.height); i++) {
        const screen = (isX ? box.left : box.top) + i + 0.5
        if (screen < (isX ? strip.left : strip.top) || screen > (isX ? strip.right : strip.bottom)) continue
        if (isX ? alpha(i, 0) && alpha(i, 14) : alpha(0, i) && alpha(14, i)) found.push((screen - origin) / f.zoom)
      }
    }
    return found
  }, axis)

  /** every full tick names a multiple of `step` document px (within 1.5 screen px), and there are several */
  const expectAligned = async (page, step) => {
    await nextFrames(page)
    const zoom = await page.evaluate(() => window.svgEditor.svgCanvas.getZoom())
    for (const axis of ['x', 'y']) {
      const found = await ticks(page, axis)
      expect(found.length, `${axis} ticks`).toBeGreaterThan(3)
      const off = found.map((v) => Math.abs(v - Math.round(v / step) * step) * zoom)
      expect(Math.max(...off), `${axis} ticks off by (screen px)`).toBeLessThan(1.5)
    }
  }

  test('ticks name the document positions under them once the rulers are switched on', async ({ page }) => {
    await showRulers(page)
    await expectAligned(page, 50)
  })

  test('they stay aligned when scrolled to either end of a zoomed drawing', async ({ page }) => {
    await showRulers(page)
    await setZoom(page, 2)
    for (const to of [1e6, 0, 333]) {
      await page.evaluate((v) => { window.svgEditor.workarea.scrollLeft = v; window.svgEditor.workarea.scrollTop = v }, to)
      await expectAligned(page, 50)
    }
  })

  test('they stay aligned after being switched off and on while scrolled, and after the window grows', async ({ page }) => {
    await showRulers(page)
    await page.evaluate(() => { window.svgEditor.workarea.scrollLeft = 300; window.svgEditor.workarea.scrollTop = 200 })
    await showRulers(page, false)
    await showRulers(page)
    await expectAligned(page, 50)
    await page.setViewportSize({ width: 1700, height: 1000 })
    await expectAligned(page, 50)
  })

  test('the zero tick reads 0 in a unit fine enough for decimal labels', async ({ page }) => {
    await page.evaluate(() => {
      window.__labels = []
      const fillText = CanvasRenderingContext2D.prototype.fillText
      CanvasRenderingContext2D.prototype.fillText = function (s, x, y) {
        if (this.canvas.closest('#ruler_x')) window.__labels.push(String(s))
        return fillText.call(this, s, x, y)
      }
    })
    await showRulers(page, true, 'in')
    await setZoom(page, 2)
    await page.evaluate(() => { window.__labels = []; window.svgEditor.rulers.updateRulers() })
    const labels = await page.evaluate(() => window.__labels)
    expect(labels).toContain('0.0')
    expect(labels).toContain('0.5')
    expect(labels.filter((l) => l.includes('K') || l.startsWith('-0.0'))).toEqual([])
    await expectAligned(page, 48) // half an inch
  })

  test('ticks take the theme\'s ruler colour, following a theme switch by the host', async ({ page }) => {
    await showRulers(page)
    const colours = () => page.evaluate(() => {
      const canvas = document.querySelector('#ruler_x canvas')
      const data = canvas.getContext('2d').getImageData(0, 14, canvas.width, 1).data
      const token = getComputedStyle(document.querySelector('#ruler_x')).getPropertyValue('--ruler-tick').trim()
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 255) return { painted: '#' + [...data.slice(i, i + 3)].map((c) => c.toString(16).padStart(2, '0')).join(''), token: token.toLowerCase() }
      }
      return { painted: null, token }
    })
    for (const theme of ['theme-light', 'theme-dark']) {
      await page.evaluate((t) => {
        const root = document.querySelector('.svg_editor')
        root.classList.remove('theme-light', 'theme-dark')
        root.classList.add(t)
      }, theme)
      await nextFrames(page)
      const { painted, token } = await colours()
      expect(painted, theme).toBe(token)
    }
  })

  for (const on of [true, false]) {
    test(`Ctrl+wheel zoom keeps the point under the pointer still, rulers ${on ? 'on' : 'off'}`, async ({ page }) => {
      await showRulers(page, on)
      await setZoom(page, 1)
      await nextFrames(page)
      const at = { x: 800, y: 450 }
      const under = () => page.evaluate(({ x, y }) => {
        const f = window.svgEditor.automation.frame()
        return { x: (x - f.rootLeft - f.contentX) / f.zoom, y: (y - f.rootTop - f.contentY) / f.zoom, zoom: f.zoom }
      }, at)
      const before = await under()
      await page.mouse.move(at.x, at.y)
      for (const delta of [-120, -120, 120]) {
        const zoom = (await under()).zoom
        await page.keyboard.down('Control')
        await page.mouse.wheel(0, delta)
        await page.keyboard.up('Control')
        await expect.poll(async () => (await under()).zoom).not.toBe(zoom)
        const now = await under()
        expect(Math.abs(now.x - before.x) * now.zoom, 'x moved (screen px)').toBeLessThan(2)
        expect(Math.abs(now.y - before.y) * now.zoom, 'y moved (screen px)').toBeLessThan(2)
      }
    })
  }
})
