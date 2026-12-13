import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'
import { FEATURES } from '../../src/editor/features.ts'

// The feature index (features.ts) drives Command Search's feature results and the panel sections' "?" docs buttons
// (featureHelp.ts). Docs open through window.open, stubbed here to record the URL.
test.describe('Feature help', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.__opened = []
      window.open = (url) => { window.__opened.push(url); return null }
    })
  })

  const search = async (page, query) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_command_search'))
    const input = page.locator('se-command-search-dialog #cs_search')
    await input.fill(query)
    return input
  }

  test('every feature points at a control the default editor has', async ({ page }) => {
    const missing = await page.evaluate((targets) => targets.filter((t) => !document.querySelector(t)), FEATURES.map((f) => f.target))
    expect(missing).toEqual([])
  })

  test('on an empty canvas, every feature without a hint flashes its control or the flyout it is folded into', async ({ page }) => {
    const silent = await page.evaluate((features) => {
      const dialog = document.querySelector('se-command-search-dialog')
      return features.filter((f) => {
        document.querySelectorAll('.cmd-search-flash').forEach((el) => el.classList.remove('cmd-search-flash'))
        dialog._activate(`feature:${f.slug}`)
        return !document.querySelector('.cmd-search-flash')
      }).map((f) => f.slug)
    }, FEATURES.filter((f) => !f.needs))
    expect(silent).toEqual([])
    // the rectangle tool sits in the shapes flyout
    expect(await page.evaluate(() => {
      document.querySelector('se-command-search-dialog')._activate('feature:rectangle-and-square')
      return document.querySelector('.cmd-search-flash')?.id
    })).toBe('tools_shapes')
  })

  test('a feature whose section the selection hides shows a hint until the section appears', async ({ page }) => {
    const input = await search(page, 'clipping')
    await input.press('Enter')
    const hint = page.locator('#tab_properties .feature_hint')
    await expect(hint).toContainText('Select an object')
    expect(await page.evaluate(() => document.querySelector('#tab_properties').classList.contains('active'))).toBe(true)

    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const a = c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { x: 100, y: 100, width: 150, height: 100, id: c.getNextId() } })
      c.selectOnly([a])
    })
    await expect(hint).toHaveCount(0)
  })

  test('a shown control is flashed, with no hint', async ({ page }) => {
    const input = await search(page, 'stroke properties')
    await input.press('Enter')
    await expect(page.locator('#stroke_style.cmd-search-flash')).toHaveCount(1)
    await expect(page.locator('.feature_hint')).toHaveCount(0)
  })

  test('a keyword finds a feature, and Shift+Enter or its "?" opens the docs page', async ({ page }) => {
    await search(page, 'feather')
    const row = page.locator('se-command-search-dialog .cs-row[data-id="feature:clipping-and-masking"]')
    await expect(row.locator('.cs-docs')).toHaveCount(1)
    await row.locator('.cs-docs').click()
    // Shift+Enter acts on the highlighted row: the feature is the first match for its own name
    const input2 = await search(page, 'clipping')
    await expect(page.locator('se-command-search-dialog .cs-row.selected')).toHaveAttribute('data-id', 'feature:clipping-and-masking')
    await input2.press('Shift+Enter')
    expect(await page.evaluate(() => window.__opened)).toEqual([
      'https://idanariav.github.io/svgedit/clipping-and-masking',
      'https://idanariav.github.io/svgedit/clipping-and-masking'
    ])
  })

  test('section headers carry a "?" docs button that does not toggle the header', async ({ page }) => {
    const slugs = await page.evaluate(() => [...document.querySelectorAll('.section_help')].map((b) => b.dataset.slug))
    expect(slugs).toEqual(expect.arrayContaining(['clipping-and-masking', 'blur', 'stroke-properties', 'drop-shadow', 'style-presets']))
    // Shadow's header is a disclosure button: the "?" sits beside it and leaves it closed
    const expanded = await page.evaluate(() => {
      const help = document.querySelector('#shadow_panel .section_help')
      const header = help.previousElementSibling
      const before = header.getAttribute('aria-expanded')
      help.click()
      return [before, header.getAttribute('aria-expanded')]
    })
    expect(expanded[0]).toBe(expanded[1])
    expect(await page.evaluate(() => window.__opened)).toEqual(['https://idanariav.github.io/svgedit/drop-shadow'])
  })

  test('docsBaseUrl "" turns every docs link off', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.setConfig({ docsBaseUrl: '' }))
    await search(page, 'feather')
    await expect(page.locator('se-command-search-dialog .cs-docs')).toHaveCount(0)
  })
})
