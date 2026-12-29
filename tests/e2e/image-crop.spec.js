import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A crop session is view state: its box is never part of the drawing, it ends with whatever ends it, and what Apply keeps
// is what the box showed.
test.describe('image crop', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await addImage(page, { x: 50, y: 50, width: 200, height: 100 })
  })

  /** A 100x100 picture, red left half and blue right half, in a box twice as wide (so it is letterboxed), selected. */
  const addImage = (page, box) => page.evaluate((box) => {
    const c = document.createElement('canvas')
    c.width = c.height = 100
    const x = c.getContext('2d')
    x.fillStyle = 'red'; x.fillRect(0, 0, 50, 100)
    x.fillStyle = 'blue'; x.fillRect(50, 0, 50, 100)
    const canvas = window.svgEditor.svgCanvas
    canvas.transact('Add', () => {
      const image = canvas.addSVGElementsFromJson({ element: 'image', attr: { ...box, id: 'pic' } })
      canvas.setHref(image, c.toDataURL())
    })
    canvas.selectOnly([canvas.getElement('pic')])
  }, box)

  const run = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)
  const state = (page) => page.evaluate(() => {
    const canvas = window.svgEditor.svgCanvas
    return {
      mode: canvas.getMode(),
      cropping: canvas.imageCrop.isCropping(),
      saved: canvas.getSvgString().includes('#3b82f6'),
      handles: canvas.getSvgRoot().querySelectorAll('.se-image-crop circle').length
    }
  })
  const closed = { cropping: false, saved: false, handles: 0 }

  test('a save while cropping does not write the crop box', async ({ page }) => {
    await run(page, 'tool_image_crop')
    expect(await state(page)).toEqual({ mode: 'imagecrop', cropping: true, saved: false, handles: 8 })
  })

  test('leaving for another tool ends the crop', async ({ page }) => {
    await run(page, 'tool_image_crop')
    await run(page, 'tool_rect')
    expect(await state(page)).toEqual({ mode: 'rect', ...closed })
  })

  for (const key of ['Delete', 'ArrowRight', 'ControlOrMeta+z', 'ControlOrMeta+d']) {
    test(`${key} changes the drawing, so it ends the crop`, async ({ page }) => {
      await run(page, 'tool_image_crop')
      await page.keyboard.press(key)
      expect(await state(page)).toEqual({ mode: 'select', ...closed })
    })
  }

  test('loading another drawing ends the crop', async ({ page }) => {
    await run(page, 'tool_image_crop')
    await page.evaluate(() => window.svgEditor.svgCanvas.setSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><g class="layer"><title>L</title></g></svg>'))
    expect(await state(page)).toEqual({ mode: 'select', ...closed })
  })

  test('the box follows a zoom', async ({ page }) => {
    await run(page, 'tool_image_crop')
    const gap = () => page.evaluate(() => {
      const root = window.svgEditor.svgCanvas.getSvgRoot()
      const a = root.querySelector('.se-image-crop rect').getBoundingClientRect()
      const b = window.svgEditor.svgCanvas.getElement('pic').getBoundingClientRect()
      // the picture is letterboxed: its element box is the middle half of the crop box
      return Math.abs((a.x + a.width / 2) - (b.x + b.width / 2)) + Math.abs(a.y - b.y)
    })
    await page.evaluate(() => window.svgEditor.bottomPanel.changeZoom({ value: 200 }))
    await expect.poll(gap).toBeLessThan(2)
  })

  test('Apply keeps what the box showed of a letterboxed picture, where it showed it', async ({ page }) => {
    await run(page, 'tool_image_crop')
    // drag the right edge to the middle of the box: what stays is the blank left margin and the red half
    const handle = await page.locator('.se-image-crop circle').nth(3).boundingBox()
    const box = await page.locator('.se-image-crop rect').boundingBox()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, handle.y + handle.height / 2, { steps: 5 })
    await page.mouse.up()
    await run(page, 'tool_image_crop_apply')
    await expect.poll(async () => (await state(page)).cropping).toBe(false)
    const result = await page.evaluate(async () => {
      const canvas = window.svgEditor.svgCanvas
      const image = canvas.getElement('pic')
      const picture = new Image()
      picture.src = canvas.getHref(image)
      await picture.decode()
      return { box: ['x', 'y', 'width', 'height'].map((a) => Math.round(Number(image.getAttribute(a)))), pixels: [picture.width, picture.height] }
    })
    expect(result).toEqual({ box: [100, 50, 50, 100], pixels: [50, 100] })
  })

  test('a box saved in a drawing by the old crop is reported by checkDrawing', async ({ page }) => {
    test.info().annotations.push({ type: 'allow-corrupt-drawing', description: 'the old corruption, loaded on purpose' })
    const codes = await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      const dot = '<circle cx="0" cy="0" r="5" fill="#3b82f6" stroke="#fff"/>'
      canvas.setSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><g class="layer"><title>L</title>' +
        '<g id="se-imagecrop-overlay"><rect width="20" height="10" fill="transparent" stroke="#3b82f6"/>' + dot.repeat(8) + '</g></g></svg>')
      return canvas.checkDrawing().map((f) => f.code)
    })
    expect(codes).toContain('crop-box-leak')
  })

  test('in a turned, scaled group the box lies on the image and drags in the image coordinates', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.transact('Group', () => {
        const image = canvas.getElement('pic')
        const g = canvas.addSVGElementsFromJson({ element: 'g', attr: { id: 'holder', transform: 'translate(300,40) rotate(30) scale(1.5)' } })
        image.setAttribute('preserveAspectRatio', 'none')
        g.append(image)
      })
    })
    await run(page, 'tool_image_crop')
    const rect = page.locator('.se-image-crop rect')
    const on = await rect.boundingBox()
    // geometry against geometry (a boundingBox() would count the box's stroke)
    const [drawn, shown] = await page.evaluate(() => [
      window.svgEditor.svgCanvas.getSvgRoot().querySelector('.se-image-crop rect'),
      window.svgEditor.svgCanvas.getElement('pic')
    ].map((el) => el.getBoundingClientRect().toJSON()))
    for (const side of ['x', 'y', 'width', 'height']) expect(Math.abs(drawn[side] - shown[side])).toBeLessThan(1)
    // shrink from the right edge, then drag the box itself and press Escape with the button still down
    const handle = await page.locator('.se-image-crop circle').nth(3).boundingBox()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(on.x + on.width / 2, on.y + on.height / 2, { steps: 5 })
    await page.mouse.up()
    expect(Number(await rect.getAttribute('width'))).toBeLessThan(150)
    const small = await rect.boundingBox()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.mouse.move(small.x + small.width / 2, small.y + small.height / 2)
    await page.mouse.down()
    await page.mouse.move(small.x + small.width / 2 + 10, small.y + small.height / 2 + 5, { steps: 3 })
    expect(Number(await rect.getAttribute('x'))).toBeGreaterThan(50)
    await page.keyboard.press('Escape')
    await page.mouse.move(small.x, small.y, { steps: 3 })
    await page.mouse.up()
    expect(errors).toEqual([])
    expect(await state(page)).toEqual({ mode: 'select', ...closed })
  })

  test('Apply is one step: undo and redo bring the whole image and the crop back', async ({ page }) => {
    const markup = () => page.evaluate(() => window.svgEditor.svgCanvas.getElement('pic').outerHTML)
    const before = await markup()
    await run(page, 'tool_image_crop')
    const handle = await page.locator('.se-image-crop circle').nth(7).boundingBox()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(handle.x + 80, handle.y + handle.height / 2, { steps: 5 })
    await page.mouse.up()
    await run(page, 'tool_image_crop_apply')
    await expect.poll(async () => (await state(page)).cropping).toBe(false)
    const after = await markup()
    expect(after).not.toBe(before)
    await run(page, 'tool_undo')
    expect(await markup()).toBe(before)
    await run(page, 'tool_redo')
    expect(await markup()).toBe(after)
  })
})
