import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// "Convert to editable SVG": each style of the dialog traces a picture (a 3 px bar, a 3 px diagonal and a filled block)
// into editable paths laid over it, in one undo step.
test.describe('Image tracing', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title></g>
    </svg>`)
    // A 200 x 120 picture: a 3 px bar, a 3 px diagonal and a filled block.
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 200
      canvas.height = 120
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 200, 120)
      ctx.strokeStyle = '#000'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(10, 20)
      ctx.lineTo(150, 20)
      ctx.moveTo(10, 100)
      ctx.lineTo(90, 40)
      ctx.stroke()
      ctx.fillStyle = '#000'
      ctx.fillRect(130, 60, 60, 50)
      const c = window.svgEditor.svgCanvas
      const img = c.addSVGElementsFromJson({
        element: 'image',
        attr: { id: c.getNextId(), x: 100, y: 100, width: 200, height: 120 }
      })
      c.setHref(img, canvas.toDataURL('image/png'))
      c.selectOnly([img], true)
    })
  })

  /** Open the dialog, choose a style and Convert. */
  const convert = async (page, style) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_trace_image'))
    const dialog = page.locator('se-trace-dialog')
    await dialog.locator('#trace_preset').selectOption(style)
    await dialog.locator('#trace_ok').click()
  }

  test('Line art (centerlines) hides the palette size and traces thin lines as stroked open paths', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_trace_image'))
    const dialog = page.locator('se-trace-dialog')
    await expect(dialog.locator('#trace_colors_field')).toBeHidden() // Auto color finds its own colours
    await dialog.locator('#trace_preset').selectOption('color')
    await expect(dialog.locator('#trace_colors_field')).toBeVisible()
    await dialog.locator('#trace_preset').selectOption('strokes')
    await expect(dialog.locator('#trace_colors_field')).toBeHidden()
    const undoBefore = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await dialog.locator('#trace_ok').click()

    const paths = page.locator('#svgcontent g.layer path')
    await expect(paths).toHaveCount(2) // the bar and the diagonal; the block is wider than a line
    for (const p of await paths.all()) {
      expect(await p.getAttribute('fill')).toBe('none')
      expect(await p.getAttribute('stroke')).toBe('#000000')
      const width = parseFloat(await p.getAttribute('stroke-width'))
      expect(width).toBeGreaterThan(2.4) // a 3 px canvas stroke, anti-aliased then thresholded
      expect(width).toBeLessThan(4.6)
      expect((await p.getAttribute('d')).trim()).not.toMatch(/Z$/)
    }
    // Laid over the picture (100,100 on the canvas, same size): the bar is at the picture's x 10..150, y 20.
    const bar = await page.evaluate(() => {
      const el = [...document.querySelectorAll('#svgcontent g.layer path')]
        .sort((a, b) => a.getBBox().y - b.getBBox().y)[0]
      const box = el.getBBox()
      const m = el.getCTM()
      const page = document.querySelector('#svgcontent g.layer').getCTM()
      const toLayer = page.inverse().multiply(m)
      return { x: box.x + toLayer.e, y: box.y + toLayer.f + box.height / 2, w: box.width }
    })
    expect(bar.x).toBeGreaterThan(105)
    expect(bar.x).toBeLessThan(116)
    expect(bar.y).toBeGreaterThan(115)
    expect(bar.y).toBeLessThan(125)
    expect(bar.w).toBeGreaterThan(130)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(undoBefore + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await expect(paths).toHaveCount(0)
  })

  test('a style that finds nothing in the image says so and adds nothing', async ({ page }) => {
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 80
      canvas.height = 80
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 80, 80)
      ctx.fillStyle = '#000'
      ctx.fillRect(10, 10, 60, 60)
      const c = window.svgEditor.svgCanvas
      c.setHref(c.getSelectedElements()[0], canvas.toDataURL('image/png'))
    })
    await convert(page, 'strokes')
    await expect(page.locator('se-trace-dialog #trace_error')).toContainText('Nothing was found')
    await expect(page.locator('#svgcontent g.layer path')).toHaveCount(0)
  })

  test('Auto color fills the picture whole: one dark path, the white paper left out', async ({ page }) => {
    await convert(page, 'auto')
    const paths = page.locator('#svgcontent g.layer path')
    await expect(paths).toHaveCount(1)
    expect(await paths.first().getAttribute('stroke')).toBeNull()
    expect(await paths.first().getAttribute('fill')).toMatch(/^#[0-3]/)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await expect(paths).toHaveCount(0)
  })

  test('Lines and fills makes the block a fill and the bar and diagonal strokes', async ({ page }) => {
    await convert(page, 'lines')
    const paths = page.locator('#svgcontent g.layer path')
    await expect(paths).toHaveCount(3)
    const strokes = await paths.evaluateAll((els) => els.filter((e) => e.getAttribute('stroke')).length)
    expect(strokes).toBe(2)
  })

  test('the style sets the sliders and shows only the controls it uses; Noise reaches the trace', async ({ page }) => {
    // a 6 x 6 px speck (36 px) beside the bar, block and diagonal
    await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      const img = c.getSelectedElements()[0]
      const picture = new Image()
      picture.src = c.getHref(img)
      await picture.decode()
      const canvas = document.createElement('canvas')
      canvas.width = picture.width
      canvas.height = picture.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(picture, 0, 0)
      ctx.fillStyle = '#000'
      ctx.fillRect(170, 20, 6, 6)
      c.setHref(img, canvas.toDataURL('image/png'))
    })
    await page.evaluate(() => window.svgEditor.commands.run('tool_trace_image'))
    const dialog = page.locator('se-trace-dialog')
    await dialog.locator('#trace_preset').selectOption('bw')
    await expect(dialog.locator('#trace_colors_field')).toBeHidden()
    await expect(dialog.locator('#trace_white_field')).toBeHidden()
    expect(await dialog.locator('#trace_corners').inputValue()).toBe('75')
    await dialog.locator('#trace_noise').fill('60')
    await expect(dialog.locator('#trace_noise_val')).toHaveText('60')
    await dialog.locator('#trace_ok').click()
    const subpaths = async () => page.evaluate(() => (document.querySelector('#svgcontent g.layer path').getAttribute('d').match(/M/g) || []).length)
    await expect(page.locator('#svgcontent g.layer path')).toHaveCount(1)
    expect(await subpaths()).toBe(3) // bar, diagonal and block; the speck is under Noise
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent g.layer image')], true))
    await page.evaluate(() => window.svgEditor.commands.run('tool_trace_image'))
    await dialog.locator('#trace_preset').selectOption('bw')
    await dialog.locator('#trace_ok').click()
    await expect(page.locator('#svgcontent g.layer path')).toHaveCount(1)
    expect(await subpaths()).toBe(4)
  })

  // Where each corner of the picture's black block is drawn: the image's own point (30..90 x 60..110 inside its box),
  // and the traced path's bounds, both in the content's coordinates.
  const setImage = (page, attrs, wrap) => page.evaluate(({ attrs, wrap }) => {
    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 120
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 200, 120)
    ctx.fillStyle = '#000'
    ctx.fillRect(20, 20, 60, 30)
    const c = window.svgEditor.svgCanvas
    const img = c.getSelectedElements()[0]
    c.setHref(img, canvas.toDataURL('image/png'))
    for (const [k, v] of Object.entries(attrs)) img.setAttribute(k, v)
    if (wrap) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
      g.id = 'frame'
      g.setAttribute('transform', wrap)
      img.replaceWith(g)
      g.append(img)
      c.setContext(g)
    }
    c.selectOnly([img], true)
  }, { attrs, wrap })

  /** The page-space bounds of a user-space rect of an element. */
  const boundsOf = (page, selector, rect) => page.evaluate(({ selector, rect }) => {
    const el = document.querySelector(selector)
    const r = rect ?? el.getBBox()
    const m = document.querySelector('#svgcontent').getScreenCTM().inverse().multiply(el.getScreenCTM())
    const pts = [[r.x, r.y], [r.x + r.width, r.y], [r.x, r.y + r.height], [r.x + r.width, r.y + r.height]]
      .map(([x, y]) => new DOMPoint(x, y).matrixTransform(m))
    const xs = pts.map((p) => p.x)
    const ys = pts.map((p) => p.y)
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round)
  }, { selector, rect })

  const expectOver = async (page, userRect) => {
    await expect(page.locator('#svgcontent path[fill^="#"]')).toHaveCount(1)
    const want = await boundsOf(page, '#svgcontent image', userRect)
    const got = await boundsOf(page, '#svgcontent path[fill^="#"]')
    got.forEach((v, i) => expect(Math.abs(v - want[i]), `${got} over ${want}`).toBeLessThanOrEqual(1))
  }

  // The block is at 20..80 x 20..50 of the 200 x 120 picture, the image at 100,100.
  const BLOCK = { x: 120, y: 120, width: 60, height: 30 }
  for (const [name, transform] of [
    ['turned', 'rotate(30 200 160)'],
    ['mirrored', 'matrix(-1 0 0 1 400 0)'],
    ['skewed', 'skewX(20)'],
    ['turned and mirrored', 'rotate(30 200 160) matrix(-1 0 0 1 400 0)']
  ]) {
    test(`the trace of a ${name} image lies on the picture`, async ({ page }) => {
      await setImage(page, { transform })
      await convert(page, 'auto')
      await expectOver(page, BLOCK)
      // and a turned result is in the editor's rotation form: stating its own angle again keeps it in place
      await page.evaluate(() => {
        const c = window.svgEditor.svgCanvas
        c.setRotationAngle(c.getRotationAngle(c.getSelectedElements()[0]))
      })
      await expectOver(page, BLOCK)
    })
  }

  test('the trace of an image inside an entered, turned group lies on the picture, in that group', async ({ page }) => {
    await setImage(page, {}, 'translate(40 30) rotate(20 200 160)')
    await convert(page, 'auto')
    await expectOver(page, BLOCK)
    await expect(page.locator('#frame path[fill^="#"]')).toHaveCount(1)
  })

  test('a trace of several paths is grouped over a turned image, in one undo step', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements()[0].setAttribute('transform', 'rotate(30 200 160)'))
    const undoBefore = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await convert(page, 'lines')
    await expect(page.locator('#svgcontent g.layer > g path')).toHaveCount(3)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(undoBefore + 1)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    await expect(page.locator('#svgcontent g.layer path')).toHaveCount(0)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
    await expect(page.locator('#svgcontent g.layer > g path')).toHaveCount(3)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent g.layer > g')], true))
    // the picture's strokes and block span x 10..190, y 20..110 of its 200 x 120
    const want = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const group = c.getSelectedElements()[0]
      const image = document.querySelector('#svgcontent image')
      const toImage = image.getCTM().inverse().multiply(group.getCTM())
      const box = group.getBBox()
      const a = new DOMPoint(box.x, box.y).matrixTransform(toImage)
      const b = new DOMPoint(box.x + box.width, box.y + box.height).matrixTransform(toImage)
      return [a.x, a.y, b.x, b.y]
    })
    for (const [i, v] of [110, 120, 290, 210].entries()) expect(Math.abs(want[i] - v)).toBeLessThan(4)
    // the group is in the editor's rotation form: stating its own angle again leaves it where it is
    const before = await boundsOf(page, '#svgcontent g.layer > g')
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setRotationAngle(c.getRotationAngle(c.getSelectedElements()[0]))
    })
    expect(await boundsOf(page, '#svgcontent g.layer > g')).toEqual(before)
  })

  test('the trace of a letterboxed image lies on the picture, not on the whole box', async ({ page }) => {
    await setImage(page, { width: 200, height: 240 }) // meet: the picture sits at y 160..280
    await convert(page, 'auto')
    await expectOver(page, { x: 120, y: 180, width: 60, height: 30 })
  })

  test('the trace of a sliced image covers only what the box shows', async ({ page }) => {
    await setImage(page, { width: 100, height: 120, preserveAspectRatio: 'xMinYMin slice' }) // the right half is cut off
    await convert(page, 'auto')
    await expectOver(page, BLOCK)
  })

  for (const [how, act] of [
    ['Cancel', (dialog) => dialog.locator('#trace_cancel').click()],
    ['Escape', (dialog, page) => page.keyboard.press('Escape')]
  ]) {
    test(`${how} while converting adds nothing`, async ({ page }) => {
      // hold the picture back until the dialog has been dismissed
      let release
      const held = new Promise((resolve) => { release = resolve })
      const dataUrl = await page.evaluate(() => window.svgEditor.svgCanvas.getHref(document.querySelector('#svgcontent image')))
      const png = Buffer.from(dataUrl.split(',')[1], 'base64')
      await page.route('**/held.png', async (route) => {
        await held
        await route.fulfill({ contentType: 'image/png', body: png })
      })
      await page.evaluate(() => {
        const c = window.svgEditor.svgCanvas
        c.setHref(c.getSelectedElements()[0], '/held.png')
      })
      const undoBefore = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
      await convert(page, 'auto')
      const dialog = page.locator('se-trace-dialog')
      await expect(dialog.locator('#trace_ok')).toBeDisabled()
      await act(dialog, page)
      await expect(dialog.locator('#trace_box')).toBeHidden()
      release()
      await page.waitForTimeout(1500) // the held picture arrives and is traced
      await expect(page.locator('#svgcontent g.layer path')).toHaveCount(0)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(undoBefore)
    })
  }

  test('a picture that arrives after the drawing was replaced is not traced into the new one', async ({ page }) => {
    let release
    const held = new Promise((resolve) => { release = resolve })
    const dataUrl = await page.evaluate(() => window.svgEditor.svgCanvas.getHref(document.querySelector('#svgcontent image')))
    await page.route('**/held.png', async (route) => {
      await held
      await route.fulfill({ contentType: 'image/png', body: Buffer.from(dataUrl.split(',')[1], 'base64') })
    })
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setHref(c.getSelectedElements()[0], '/held.png')
    })
    await convert(page, 'auto')
    await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title></g></svg>')
    release()
    await expect(page.locator('se-trace-dialog #trace_error')).toContainText('no longer in the drawing')
    await expect(page.locator('#svgcontent g.layer path')).toHaveCount(0)
  })
})
