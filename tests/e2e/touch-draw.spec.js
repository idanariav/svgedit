import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Fingers on the canvas (core/touch.ts, core/pen-input.ts): one pointer owns the press. A second finger on a touch shell
// is a pinch, which takes the first finger's press back; anywhere else it is ignored. The events are the browser's own
// (CDP touch input: pointer events, then touch events, per contact).
test.use({ hasTouch: true })

const SVG = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>
  <rect id="a" x="80" y="120" width="140" height="90" fill="#e53e3e"/></g></svg>`

const open = async (page, uiMode) => {
  await page.setViewportSize({ width: 1180, height: 800 })
  await visitAndApproveStorage(page)
  if (uiMode) {
    await page.evaluate((m) => window.svgEditor.configObj.pref('uiMode', m, true), uiMode)
    await page.reload()
    await page.waitForSelector('#ts_toolgroup .tbtn', { state: 'attached' })
  }
  await page.waitForTimeout(600)
  await setSvgSource(page, SVG)
}

const fingers = async (page) => {
  const cdp = await page.context().newCDPSession(page)
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) })
  return {
    down: (...p) => send('touchStart', p),
    move: (...p) => send('touchMove', p),
    up: (...p) => send('touchEnd', p),
    cancel: () => send('touchCancel', [])
  }
}

/** A document point on the screen. */
const at = (page, x, y) => page.evaluate(([x, y]) => {
  const root = document.querySelector('#svgroot').getBoundingClientRect()
  const content = document.querySelector('#svgcontent')
  const zoom = window.svgEditor.svgCanvas.getZoom()
  return [root.left + Number(content.getAttribute('x')) + x * zoom, root.top + Number(content.getAttribute('y')) + y * zoom]
}, [x, y])

const setMode = (page, mode) => page.evaluate((m) => window.svgEditor.svgCanvas.setMode(m), mode)

const drawing = (page) => page.evaluate(() => ({
  layer: document.querySelector('#svgcontent g.layer').innerHTML,
  undo: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize()
}))

const pathsBox = (page) => page.evaluate(() => [...document.querySelectorAll('#svgcontent g.layer path')].map((p) => {
  const b = p.getBBox()
  return { x: b.x, y: b.y, right: b.x + b.width, bottom: b.y + b.height }
}))

const drag = async (f, id, from, to, steps = 6, others = []) => {
  for (let i = 1; i <= steps; i++) {
    await f.move([id, from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps], ...others)
  }
}

test.describe('Pinch on a touch shell', () => {
  for (const mode of ['brush', 'blobbrush', 'fhpath', 'rect']) {
    test(`takes back the ${mode} press the first finger began`, async ({ page }) => {
      await open(page, 'tablet')
      await setMode(page, mode)
      const before = await drawing(page)
      const f = await fingers(page)
      const a = await at(page, 300, 200)
      const b = await at(page, 360, 240)
      await f.down([1, ...a])
      await drag(f, 1, a, b)
      await f.down([1, ...b], [2, b[0] + 120, b[1] + 80])
      await f.move([1, b[0] - 30, b[1] - 20], [2, b[0] + 160, b[1] + 100])
      await f.up()
      await page.waitForTimeout(300)
      expect(await drawing(page)).toEqual(before)
    })
  }

  test('puts back the shape the first finger was moving', async ({ page }) => {
    await open(page, 'tablet')
    await setMode(page, 'select')
    const before = await drawing(page)
    const f = await fingers(page)
    const a = await at(page, 150, 165)
    const b = await at(page, 250, 265)
    await f.down([1, ...a])
    await drag(f, 1, a, b)
    await f.down([1, ...b], [2, b[0] + 120, b[1] + 80])
    await f.up()
    await page.waitForTimeout(300)
    expect(await drawing(page)).toEqual(before)
  })

  for (const mode of ['path', 'curvature']) {
    test(`keeps the ${mode} draft as the taps before it left it`, async ({ page }) => {
      await open(page, 'tablet')
      await setMode(page, mode)
      const f = await fingers(page)
      for (const [x, y] of [[300, 100], [360, 160]]) {
        await f.down([1, ...await at(page, x, y)])
        await f.up()
        await page.waitForTimeout(350)
      }
      const p = await at(page, 450, 300)
      await f.down([1, ...p])
      await f.down([1, ...p], [2, p[0] + 100, p[1]])
      await f.up()
      await page.evaluate(() => window.svgEditor.automation.key('Enter'))
      await page.waitForTimeout(300)
      const boxes = await pathsBox(page)
      expect(boxes).toHaveLength(1)
      expect(boxes[0].right).toBeLessThan(380)
      expect(boxes[0].bottom).toBeLessThan(180)
    })
  }

  test('does not jump the view when two fingers land during a pan', async ({ page }) => {
    await open(page, 'tablet')
    await setMode(page, 'ext-panning')
    const f = await fingers(page)
    const scroll = () => page.evaluate(() => { const w = document.querySelector('#workarea'); return [w.scrollLeft, w.scrollTop] })
    const a = await at(page, 300, 200)
    await f.down([1, ...a])
    await drag(f, 1, a, [a[0] + 30, a[1] + 20])
    const panned = await scroll()
    await f.down([1, a[0] + 30, a[1] + 20], [2, a[0] + 150, a[1] + 120])
    await f.up()
    await page.waitForTimeout(300)
    expect(await scroll()).toEqual(panned)
  })

  test('keeps a line being cut: only the vertex the pinching finger placed goes', async ({ page }) => {
    await open(page, 'tablet')
    await setMode(page, 'cutter')
    const f = await fingers(page)
    const tap = async (x, y) => { await f.down([1, ...await at(page, x, y)]); await f.up() }
    await tap(300, 100)
    await tap(340, 140)
    const vertices = () => page.evaluate(() => document.querySelector('#cutter_preview_line')?.getAttribute('d'))
    const line = await vertices()
    const p = await at(page, 400, 300)
    await f.down([1, ...p])
    await f.down([1, ...p], [2, p[0] + 100, p[1]])
    await f.up()
    expect((await vertices())?.startsWith(line.split(' L')[0])).toBe(true)
    expect(await vertices()).not.toContain('400')
  })
})

test.describe('A second contact outside the touch shells', () => {
  test('leaves the stroke with the finger that began it', async ({ page }) => {
    await open(page)
    await setMode(page, 'fhpath')
    const f = await fingers(page)
    const a = await at(page, 300, 100)
    const b = await at(page, 400, 100)
    const palm = await at(page, 600, 420)
    await f.down([1, ...a])
    await drag(f, 1, a, [(a[0] + b[0]) / 2, a[1]])
    await f.down([1, (a[0] + b[0]) / 2, a[1]], [2, ...palm])
    await drag(f, 1, [(a[0] + b[0]) / 2, a[1]], b, 6, [[2, palm[0] + 8, palm[1] + 8]])
    await f.up()
    await page.waitForTimeout(300)
    const boxes = await pathsBox(page)
    expect(boxes).toHaveLength(1)
    expect(boxes[0].x).toBeGreaterThan(290)
    expect(boxes[0].right).toBeLessThan(410)
    expect(boxes[0].bottom).toBeLessThan(110)
  })

  // A pen that sends no touch events (pointer and mouse events only), with a hand on the glass.
  for (const palmFirst of [false, true]) {
    test(`a palm ${palmFirst ? 'resting before' : 'landing during'} a pen stroke is no part of it`, async ({ page }) => {
      await open(page)
      await setMode(page, 'fhpath')
      const f = await fingers(page)
      const cdp = await page.context().newCDPSession(page)
      const a = await at(page, 300, 100)
      const b = await at(page, 400, 100)
      const palm = await at(page, 600, 420)
      const pen = (type, x, y) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'pen', force: 0.5 })
      const step = async (i) => {
        await pen('mouseMoved', a[0] + (b[0] - a[0]) * i / 10, a[1])
        if (palmFirst || i > 4) await f.move([2, palm[0] + i, palm[1] + i])
      }
      if (palmFirst) await f.down([2, ...palm])
      await pen('mousePressed', ...a)
      for (let i = 1; i <= 4; i++) await step(i)
      if (!palmFirst) await f.down([2, ...palm])
      for (let i = 5; i <= 10; i++) await step(i)
      await pen('mouseReleased', ...b)
      await f.up()
      await page.waitForTimeout(300)
      const boxes = await pathsBox(page)
      expect(boxes).toHaveLength(1)
      expect(boxes[0].x).toBeGreaterThan(290)
      expect(boxes[0].right).toBeGreaterThan(390)
      expect(boxes[0].right).toBeLessThan(410)
      expect(boxes[0].bottom).toBeLessThan(110)
    })
  }

  test('a touch the system cancels draws nothing', async ({ page }) => {
    await open(page)
    await setMode(page, 'brush')
    const before = await drawing(page)
    const f = await fingers(page)
    const a = await at(page, 300, 100)
    await f.down([1, ...a])
    await drag(f, 1, a, [a[0] + 60, a[1] + 40])
    await f.cancel()
    await page.waitForTimeout(300)
    expect(await drawing(page)).toEqual(before)
  })
})
