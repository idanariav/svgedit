import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Eyedropper › Generate matching palette, on the real editor: what the dialog claims about a colour holds for the
// hex it hands out, and the contrast field shows the floor the palette was made with.
test.describe('Matching palette', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><rect id="src" x="40" y="40" width="120" height="80" fill="#f5f0e0"/></g>
    </svg>`)
    await page.evaluate(() => {
      window.svgEditor.commands.run('tool_eyedropper')
      window.svgEditor.automation.pointer([{ kind: 'click', x: 100, y: 80 }])
    })
    await page.locator('se-eyedropper-menu a[data-action="palette"]').click()
    await page.locator('se-palette-dialog #pd-purpose').selectOption('text')
  })

  /** WCAG 2 contrast of each swatch's shown hex against the sampled fill, with whether it carries the shortfall note. */
  const swatches = (page) => page.evaluate(() => {
    const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
    const bg = lum('#f5f0e0')
    return [...document.querySelector('se-palette-dialog').shadowRoot.querySelectorAll('.pd-swatch')].map((card) => ({
      hex: card.querySelector('.pd-swatch-value').textContent,
      ratio: (bg + 0.05) / (lum(card.querySelector('.pd-swatch-value').textContent) + 0.05),
      short: !!card.querySelector('.pd-swatch-degraded')
    }))
  })

  test('every hex without a shortfall note passes the minimum contrast', async ({ page }) => {
    const shown = await swatches(page)
    expect(shown).toHaveLength(8)
    expect(shown.filter((s) => !s.short && s.ratio < 4.5)).toEqual([])
  })

  test('a contrast out of range is brought into it, and an emptied field shows the floor in use', async ({ page }) => {
    const field = page.locator('se-palette-dialog #pd-min-contrast')
    await field.fill('50')
    await field.press('Tab')
    await expect(field).toHaveValue('21')
    await field.fill('')
    await field.press('Tab')
    await expect(field).toHaveValue('21')
  })

  test('it is a real modal: Tab stays in it, and Escape and a click outside close it', async ({ page }) => {
    const focusInside = () => page.evaluate(() => document.activeElement?.tagName === 'SE-PALETTE-DIALOG' || document.activeElement === document.body)
    const dialog = page.locator('se-palette-dialog')
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab')
      expect(await focusInside(), `Tab ${i + 1}`).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.evaluate(() => {
      window.svgEditor.commands.run('tool_eyedropper')
      window.svgEditor.automation.pointer([{ kind: 'click', x: 100, y: 80 }])
    })
    await page.locator('se-eyedropper-menu a[data-action="palette"]').click()
    await page.locator('se-palette-dialog .pd-head-title').click()
    await expect(dialog).toHaveCount(1)
    await page.mouse.click(20, 400)
    await expect(dialog).toHaveCount(0)
  })
})

test('the palette of a see-through fill is made against what it shows on the page', async ({ page }) => {
  await visitAndApproveStorage(page)
  await page.evaluate(() => {
    window.svgEditor.configObj.pref('uiMode', 'desktop', true)
    document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    window.svgEditor.setBackground('#ffffff')
  })
  await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title><rect x="40" y="40" width="120" height="80" fill="#000000" fill-opacity="0.2"/></g></svg>')
  await page.evaluate(() => {
    window.svgEditor.commands.run('tool_eyedropper')
    window.svgEditor.automation.pointer([{ kind: 'click', x: 100, y: 80 }])
  })
  await page.locator('se-eyedropper-menu a[data-action="palette"]').click()
  expect(await page.evaluate(() => document.querySelector('se-palette-dialog').backgroundHex)).toBe('#cccccc')
})
