import { test, expect } from './fixtures.js'
import { openMainMenu, setSvgSource, visitAndApproveStorage } from './helpers.js'

test.describe('Export', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('export button visible in menu', async ({ page }) => {
    await openMainMenu(page)
    await expect(page.locator('#tool_export')).toBeVisible()
  })

  test('export dialog opens', async ({ page }) => {
    await openMainMenu(page)
    await page.locator('#tool_export').click()
    // Scope to the region control specifically: '#export_box select' is ambiguous,
    // it also matches '#se-storage-pref's format select in the same dialog.
    await expect(page.locator('#se-export-region select')).toBeVisible()
  })

  test('PNG export of a dashed, blurred drawing reports no issues (no "undefined" notice)', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const canv = window.svgEditor.svgCanvas
      const rect = canv.addSVGElementsFromJson({
        element: 'rect',
        attr: { x: 10, y: 10, width: 60, height: 40, fill: 'none', stroke: '#000', 'stroke-width': 4, 'stroke-dasharray': '6 4', id: canv.getNextId() }
      })
      canv.selectOnly([rect])
      canv.setBlur(1, true)
      const { issues, issueCodes } = await canv.rasterExport('PNG', 1, 'test', { avoidEvent: true })
      return { issues, issueCodes }
    })
    expect(result.issues).toEqual([])
    expect(result.issueCodes).toEqual([])
  })

  test('PNG export omits hidden layers while SVG export retains them', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const canv = window.svgEditor.svgCanvas

      canv.addSVGElementsFromJson({
        element: 'rect',
        attr: { x: 10, y: 10, width: 40, height: 40, fill: '#00ff00', id: canv.getNextId() }
      })

      canv.createLayer('Hidden Layer')
      canv.addSVGElementsFromJson({
        element: 'rect',
        attr: { x: 100, y: 10, width: 40, height: 40, fill: '#ff0000', id: canv.getNextId() }
      })
      canv.setLayerVisibility('Hidden Layer', false)

      const svgStr = canv.getSvgString()
      const { datauri } = await canv.rasterExport('PNG', 1, 'test', {})

      const img = new Image()
      await new Promise((resolve, reject) => {
        img.onload = resolve
        img.onerror = reject
        img.src = datauri
      })
      const canvasEl = document.createElement('canvas')
      canvasEl.width = img.width
      canvasEl.height = img.height
      const ctx = canvasEl.getContext('2d')
      ctx.drawImage(img, 0, 0)

      return {
        svgStr,
        // Center of the visible green rect.
        visiblePixel: Array.from(ctx.getImageData(30, 30, 1, 1).data),
        // Center of the hidden red rect.
        hiddenPixel: Array.from(ctx.getImageData(120, 30, 1, 1).data)
      }
    })

    // SVG export keeps the hidden layer's markup, just flagged as not displayed.
    expect(result.svgStr).toContain('fill="#ff0000"')
    expect(result.svgStr).toContain('display="none"')

    // PNG export renders the visible layer...
    expect(result.visiblePixel).toEqual([0, 255, 0, 255])
    // ...but not the hidden one - that area stays fully transparent.
    expect(result.hiddenPixel).toEqual([0, 0, 0, 0])
  })

  test('PNG export works for a drawing from another tool that uses editor features (no xmlns:se in its root)', async ({ page }) => {
    // A file that does not declare the editor's namespace, then a feature that writes an `se:` attribute.
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <circle id="c" cx="100" cy="100" r="40" fill="none" stroke="#000" stroke-width="6" stroke-dasharray="14,10"/>
      </g></svg>`)
    const result = await page.evaluate(async () => {
      const canv = window.svgEditor.svgCanvas
      canv.selectOnly([document.getElementById('c')], true)
      canv.setDashFit(true) // writes se:dash-fit
      canv.clearSelection()
      const { datauri, svg } = await canv.rasterExport('PNG', 1, 'test', { avoidEvent: true })
      return { ok: datauri.startsWith('data:image/png'), fitted: svg.includes('se:dash-fit') }
    })
    expect(result).toEqual({ ok: true, fitted: true })
  })

  test('PNG export says which image is missing', async ({ page }) => {
    await setSvgSource(page, `<svg width="200" height="100" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><image href="/no-such-image.png" width="50" height="50"/></g></svg>`)
    const result = await page.evaluate(async () => {
      const { issues, issueCodes } = await window.svgEditor.svgCanvas.rasterExport('PNG', 1, 'test', { avoidEvent: true })
      return { issues, issueCodes }
    })
    expect(result.issueCodes).toEqual(['exportImageMissing'])
    expect(result.issues[0]).toContain('/no-such-image.png')
  })

  test('a size the browser cannot encode is refused in the dialog, and by the export with its size', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.setResolution(20000, 100))
    await openMainMenu(page)
    await page.locator('#tool_export').click()
    await page.locator('#se-scale select').selectOption('4')
    await expect(page.locator('#export_ok')).toBeDisabled()
    await expect(page.locator('#export_summary')).toContainText('too large')
    await page.locator('#se-scale select').selectOption('1')
    await expect(page.locator('#export_ok')).toBeEnabled()

    const message = await page.evaluate(() => window.svgEditor.svgCanvas
      .rasterExport('PNG', 1, 'test', { avoidEvent: true, scale: 4 }).then(() => 'exported', e => e.message))
    expect(message).toContain('80000 × 400')
  })
})

test.describe('SVG export', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="200" height="100" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Art</title><rect data-frame="1" id="frame" x="100" y="0" width="100" height="100"/>
        <rect id="art" x="120" y="20" width="40" height="40" fill="#00ff00"/></g>
      <g class="layer" display="none"><title>Off</title><rect width="5" height="5" fill="#ff00ff"/></g></svg>`)
  })

  const exportSvg = (page, opts) => page.evaluate(async (opts) => {
    const c = window.svgEditor.svgCanvas
    const before = c.getSvgString()
    const { svg, datauri, mimeType } = await c.rasterExport('SVG', 1, 'test', { avoidEvent: true, ...opts })
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    const img = new Image()
    img.src = datauri
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    return {
      mimeType,
      size: [img.width, img.height],
      attrs: ['id', 'x', 'y', 'overflow', 'viewBox'].map(a => root.getAttribute(a)),
      layers: root.querySelectorAll('g.layer').length,
      frames: root.querySelectorAll('[data-frame]').length,
      corner: Array.from(ctx.getImageData(1, 1, 1, 1).data),
      unchanged: c.getSvgString() === before
    }
  }, opts)

  test('a frame becomes a standalone file of that region, with the background when asked', async ({ page }) => {
    const result = await exportSvg(page, { crop: { x: 100, y: 0, w: 100, h: 100 }, includeBg: true, bgcolor: '#ff0000', scale: 2 })
    expect(result).toEqual({
      mimeType: 'image/svg+xml',
      size: [200, 200],
      attrs: [null, null, null, null, '100 0 100 100'],
      layers: 1,
      frames: 0,
      corner: [255, 0, 0, 255],
      unchanged: true
    })
  })

  test('the dialog offers SVG, at any size', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.setResolution(20000, 100))
    await openMainMenu(page)
    await page.locator('#tool_export').click()
    await page.locator('#se-scale select').selectOption('4')
    await page.locator('#se-storage-pref select').selectOption('SVG')
    await expect(page.locator('#export_ok')).toBeEnabled()
  })
})

test.describe('Raster formats', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="200" height="100" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Art</title><rect id="art" x="20" y="20" width="40" height="40" fill="#000000"/></g></svg>`)
  })

  test('a JPEG, which has no transparency, shows the empty page white', async ({ page }) => {
    const pixels = await page.evaluate(async () => {
      const { datauri } = await window.svgEditor.svgCanvas.rasterExport('JPEG', 1, 'test', { avoidEvent: true })
      const img = new Image()
      img.src = datauri
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      return [[150, 50], [40, 40]].map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data))
    })
    expect(pixels).toEqual([[255, 255, 255, 255], [0, 0, 0, 255]])
  })

  test('a format the browser cannot write is refused, not saved as a PNG under its name', async ({ page }) => {
    const message = await page.evaluate(() => window.svgEditor.svgCanvas
      .rasterExport('BMP', 1, 'test', { avoidEvent: true }).then(r => `exported ${r.datauri.slice(0, 20)}`, e => e.message))
    expect(message).toContain('cannot write BMP')

    await openMainMenu(page)
    await page.locator('#tool_export').click()
    await expect(page.locator('#se-storage-pref select option')).toHaveText(['PNG', 'JPEG', 'WEBP', 'SVG'])
  })
})

test.describe('Frame regions', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  // what the dialog says it will write for the frame, and the box the export crops to
  const region = async (page, frame) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Art</title>${frame}</g></svg>`)
    await openMainMenu(page)
    await page.locator('#tool_export').click()
    await page.locator('#se-export-region select').selectOption('frame')
    const summary = await page.locator('#export_summary').textContent()
    const crop = await page.evaluate(() => window.svgEditor.mainMenu.resolveFrameCrop('frame'))
    const rounded = Object.fromEntries(Object.entries(crop).map(([k, v]) => [k, Math.round(v * 100) / 100]))
    return { summary, crop: rounded }
  }

  test('a turned frame exports the area it covers', async ({ page }) => {
    const result = await region(page, '<rect data-frame="1" id="frame" x="100" y="100" width="100" height="60" transform="rotate(90 150 130)"/>')
    expect(result).toEqual({ summary: '60 × 100 px', crop: { x: 120, y: 80, w: 60, h: 100 } })
  })

  test('a frame in a moved and scaled group exports from where it stands', async ({ page }) => {
    const result = await region(page, `<g transform="translate(30 20)"><g transform="scale(2)">
      <rect data-frame="1" id="frame" x="10" y="10" width="50" height="40"/></g></g>`)
    expect(result).toEqual({ summary: '100 × 80 px', crop: { x: 50, y: 40, w: 100, h: 80 } })
  })
})
