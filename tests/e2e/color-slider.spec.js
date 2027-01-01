import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The colour dialog's drags (components/colorPicker/panels/shared/dragPointer.ts): the sliders of the gradient and
// pattern tabs, and the other dragged controls beside them, by mouse and by touch.

const setup = async (page, opacity = '1') => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await visitAndApproveStorage(page)
  await page.evaluate((opacity) => {
    const c = window.svgEditor.svgCanvas
    const el = c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { x: 100, y: 100, width: 200, height: 100, fill: '#ff0000', 'fill-opacity': opacity, id: 'r1' } })
    c.selectOnly([el], true)
  }, opacity)
  await page.waitForTimeout(300)
}
const dialog = (page) => page.locator('se-color-dialog')
const open = async (page, tab) => {
  await page.locator('#fill_color').click()
  await dialog(page).locator(`.cp-tab[data-tab="${tab}"]`).click()
}
const readouts = (page) => dialog(page).locator('.cp-slider-readout').allTextContents()
const radius = async (page) => (await readouts(page))[0]
const radiusTrack = async (page) => {
  const b = await dialog(page).locator('.cp-slider-track').first().boundingBox()
  return { at: (f) => b.x + b.width * f, y: b.y + b.height / 2 }
}
const state = (page) => dialog(page).evaluate((d) => {
  const s = d._currentPanel.getPaintState()
  return { r: s.r, cx: s.cx, angle: s.angle, stop0: s.stops[0].position, color: s.stops[0].color, alpha: s.stops[0].alpha }
})

/** One finger dragged from the middle of `locator` by (dx, dy), in steps. */
const touchDrag = async (page, locator, dx, dy) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  await locator.scrollIntoViewIfNeeded() // the gradient tabs scroll inside the popover
  const b = await locator.boundingBox()
  const x = b.x + b.width / 2
  const y = b.y + b.height / 2
  const send = (type, px, py) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: px, y: py }] })
  await send('touchStart', x, y)
  for (let i = 1; i <= 8; i++) await send('touchMove', x + dx * i / 8, y + dy * i / 8)
  await send('touchEnd')
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
}

test.describe('colour dialog sliders', () => {
  test('a press on the bar can be dragged, not only the thumb', async ({ page }) => {
    await setup(page)
    await open(page, 'radial')
    const t = await radiusTrack(page)
    await page.mouse.move(t.at(0.2), t.y)
    await page.mouse.down()
    await page.mouse.move(t.at(0.8), t.y, { steps: 5 })
    await page.mouse.up()
    expect(await radius(page)).toBe('80%')
    await page.mouse.move(t.at(0.4), t.y, { steps: 3 }) // released: the pointer passing over moves nothing
    expect(await radius(page)).toBe('80%')
  })

  test('only the primary button moves a slider', async ({ page }) => {
    await setup(page)
    await open(page, 'radial')
    const t = await radiusTrack(page)
    await page.mouse.click(t.at(0.9), t.y, { button: 'right' })
    await page.mouse.click(t.at(0.9), t.y, { button: 'middle' })
    expect(await radius(page)).toBe('50%')
  })

  test('a finger drags a slider all the way, and leaves nothing listening', async ({ page }) => {
    await setup(page)
    await open(page, 'radial')
    const thumb = dialog(page).locator('.cp-slider-thumb').first()
    await touchDrag(page, thumb, 60, 12)
    const track = await dialog(page).locator('.cp-slider-track').first().boundingBox()
    const expected = Math.round(50 + 60 / track.width * 100)
    expect(Number.parseInt(await radius(page))).toBeGreaterThanOrEqual(expected - 2)
    const after = await radius(page)
    const b = await thumb.boundingBox()
    await page.mouse.move(b.x + 2, b.y + b.height / 2)
    await page.mouse.move(b.x + 12, b.y + b.height / 2)
    expect(await radius(page)).toBe(after)
  })

  test('a finger drags the colour square, hue, alpha, centre, stop and dial', async ({ page }) => {
    await setup(page)
    await open(page, 'radial')
    const d = dialog(page)
    let before = await state(page)

    await touchDrag(page, d.locator('.cp-radial-pt[data-role="center"]'), 50, 0)
    expect((await state(page)).cx).toBeGreaterThan(before.cx + 0.1)

    await touchDrag(page, d.locator('.cp-stop').first(), 60, 10)
    expect((await state(page)).stop0).toBeGreaterThan(10)

    before = await state(page)
    const square = d.locator('.cp-hsv')
    await touchDrag(page, square, 0, 60)
    expect((await state(page)).color).not.toBe(before.color)

    await touchDrag(page, d.locator('.cp-alpha'), -60, 0)
    expect((await state(page)).alpha).toBeLessThan(40) // from the middle, 60 px left

    await d.locator('.cp-tab[data-tab="linear"]').click()
    await touchDrag(page, d.locator('.cp-dial-svg'), 25, 25)
    // from the centre, down and to the right
    expect((await state(page)).angle).toBe(135)
  })

  test('the readout of a loaded opacity is a number to read', async ({ page }) => {
    await setup(page)
    await open(page, 'linear')
    await dialog(page).locator('.cp-btn-primary').click()
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = document.querySelector('#r1')
      el.setAttribute('fill-opacity', '0.57')
      c.clearSelection()
      c.selectOnly([el], true)
    })
    await page.locator('#fill_color').click()
    expect(await readouts(page)).toEqual(['57%'])
  })
})
