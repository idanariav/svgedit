import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openPanel } from './helpers.js'

// The side panels (RightPanel.html, panelSections.ts): an icon rail, each icon opening one panel as a flyout over the canvas
// that shows only the sections that belong to it, in a fixed order of slots. With nothing selected Properties shows the
// document. A section header folds its section, the folds survive a reload, and a search result opens the panel and unfolds
// the section it lands in.

/** In the page: the visible sections of the open Properties-tab panel, by header text, "(f)" when folded. */
const sections = () => [...document.querySelectorAll('#tab_properties .props_slot > *')]
  .filter((s) => s.offsetParent)
  .map((s) => (s.querySelector('.sidepanel_section_label, #color_shift_label, .fx_disclosure')?.firstChild?.textContent ?? s.id).trim() +
    (s.classList.contains('folded') ? ' (f)' : ''))

const addRect = () => {
  const c = window.svgEditor.svgCanvas
  c.selectOnly([c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { id: 'r1', x: 100, y: 100, width: 150, height: 100 } })])
}

const PANELS = ['properties', 'appearance', 'effects', 'align', 'arrange', 'combine', 'layers', 'history']
const shownPanel = () => window.svgEditor.rightPanel.openPanel

test.describe('Side panels', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('a rail of eight icons, none open; Align, Arrange and Combine say what they need', async ({ page }) => {
    expect(await page.evaluate(() => [...document.querySelectorAll('#sidepanel_rail .rail_btn')].map((b) => b.dataset.panel))).toEqual(PANELS)
    expect(await page.evaluate(() => document.querySelector('.svg_editor').classList.contains('open'))).toBe(false)
    const state = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#sidepanel_rail .rail_btn')]
      .map((b) => [b.dataset.panel, { disabled: b.disabled, label: b.getAttribute('aria-label'), title: b.title }])))
    for (const id of ['properties', 'appearance', 'effects', 'layers', 'history']) expect(state[id].disabled, id).toBe(false)
    for (const id of ['align', 'arrange', 'combine']) {
      expect(state[id].disabled, id).toBe(true)
      expect(state[id].title, id).toContain(state[id].label)
    }
    expect(state.combine.title).toContain('two or more')
  })

  test('rail icons are drawn at the left panel icon size on a transparent button', async ({ page }) => {
    const sizes = await page.evaluate(() => [...document.querySelectorAll('#sidepanel_rail .rail_btn')].map((b) => {
      const svg = b.querySelector('svg')
      return { w: svg?.getBoundingClientRect().width, h: svg?.getBoundingClientRect().height, bg: getComputedStyle(b).backgroundColor }
    }))
    for (const s of sizes) expect(s).toEqual({ w: 22, h: 22, bg: 'rgba(0, 0, 0, 0)' })
  })

  test('nothing selected shows the document, whose size field resizes the canvas', async ({ page }) => {
    await openPanel(page)
    expect(await page.textContent('#props_kind')).toBe('Document')
    expect(await page.evaluate(sections)).toEqual(['Document'])
    await page.evaluate(() => {
      const w = document.querySelector('#doc_width')
      w.value = 800
      w.dispatchEvent(new Event('change'))
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getResolution().w)).toBe(800)
    // Recolor shows with nothing selected: it recolors the whole drawing then
    await openPanel(page, 'effects')
    expect(await page.evaluate(sections)).toEqual(['Recolor'])
    await openPanel(page, 'appearance')
    expect(await page.evaluate(sections)).toEqual(['Stroke & Blending'])
  })

  test('a rectangle: each panel shows its own sections, in slot order', async ({ page }) => {
    await page.evaluate(addRect)
    await openPanel(page)
    expect(await page.textContent('#props_kind')).toBe('Rectangle')
    const names = async (panel) => { await openPanel(page, panel); return page.evaluate(sections) }
    const props = await names('properties')
    for (const name of ['Transform', 'Rectangle', 'Corner style', 'Identity']) expect(props.findIndex((n) => n.startsWith(name)), `${name} in ${props}`).toBeGreaterThan(-1)
    expect(props.findIndex((n) => n.startsWith('Transform'))).toBeLessThan(props.findIndex((n) => n.startsWith('Rectangle')))
    expect(props.findIndex((n) => n.startsWith('Rectangle'))).toBeLessThan(props.findIndex((n) => n.startsWith('Identity')))
    expect(props).not.toContain('Stroke & Blending')
    expect(await names('appearance')).toContain('Stroke & Blending')
    const effects = await names('effects')
    for (const name of ['Blur', 'Drop Shadow', 'Glow', 'Clip & Mask']) expect(effects, name).toContain(name)
    expect(effects.indexOf('Drop Shadow')).toBeLessThan(effects.indexOf('Glow'))
    expect(await names('align')).toEqual(['Align'])
    const arrange = await names('arrange')
    expect(arrange).toContain('Arrange')
    expect(arrange).toContain('Object')
    expect(arrange).not.toContain('Align')
    expect(arrange).not.toContain('Combine')
    expect(await page.locator('#sidepanel_rail .rail_btn[data-panel="combine"]').isDisabled()).toBe(true)

    // two objects: Combine has something to show
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'ellipse', curStyles: true, attr: { id: 'e1', cx: 300, cy: 300, rx: 40, ry: 30 } })
      c.selectOnly([document.getElementById('r1'), document.getElementById('e1')])
    })
    await openPanel(page, 'properties')
    expect(await page.textContent('#props_kind')).toBe('2 objects')
    expect(await page.locator('#sidepanel_rail .rail_btn[data-panel="combine"]').isDisabled()).toBe(false)
    expect(await names('combine')).toEqual(['Combine'])
  })

  test('the Align panel aligns two rectangles, with the panel over the canvas (the canvas does not move)', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const a = c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { id: 'a', x: 50, y: 50, width: 40, height: 40 } })
      const b = c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { id: 'b', x: 200, y: 120, width: 60, height: 40 } })
      c.selectOnly([a, b])
    })
    const before = await page.evaluate(() => document.querySelector('#workarea').getBoundingClientRect().width)
    await openPanel(page, 'align')
    expect(await page.evaluate(() => document.querySelector('#workarea').getBoundingClientRect().width)).toBe(before)
    await page.locator('#align_left_btn').click()
    expect(await page.evaluate(() => ['a', 'b'].map((id) => document.getElementById(id).getBBox().x))).toEqual([50, 50])
  })

  test('the rail marks the open panel; a click on it again, or Escape, puts it away', async ({ page }) => {
    const icon = (id) => page.locator(`#sidepanel_rail .rail_btn[data-panel="${id}"]`)
    await icon('appearance').click()
    expect(await page.evaluate(shownPanel)).toBe('appearance')
    await expect(icon('appearance')).toHaveAttribute('aria-expanded', 'true')
    await expect(icon('properties')).toHaveAttribute('aria-expanded', 'false')
    await icon('appearance').click()
    await expect(icon('appearance')).toHaveAttribute('aria-expanded', 'false')
    expect(await page.evaluate(() => document.querySelector('.svg_editor').classList.contains('open'))).toBe(false)
    await icon('layers').click()
    await icon('layers').press('Escape')
    expect(await page.evaluate(() => document.querySelector('.svg_editor').classList.contains('open'))).toBe(false)
    await expect(icon('layers')).toBeFocused()
  })

  test('the rail is one tab stop; the arrow keys move along it, skipping disabled icons', async ({ page }) => {
    const tabStops = () => page.evaluate(() => [...document.querySelectorAll('#sidepanel_rail .rail_btn')].filter((b) => b.tabIndex === 0).map((b) => b.dataset.panel))
    expect(await tabStops()).toEqual(['properties'])
    await page.locator('#sidepanel_rail .rail_btn[data-panel="properties"]').focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('#sidepanel_rail .rail_btn[data-panel="appearance"]')).toBeFocused()
    await page.keyboard.press('End')
    await expect(page.locator('#sidepanel_rail .rail_btn[data-panel="history"]')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('#sidepanel_rail .rail_btn[data-panel="properties"]')).toBeFocused()
  })

  test('an open panel with nothing left to show gives way to Properties', async ({ page }) => {
    await page.evaluate(addRect)
    await openPanel(page, 'align')
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    await expect.poll(() => page.evaluate(shownPanel)).toBe('properties')
  })

  test('commands: panel_show opens a panel, panel_<id> toggles it, a panel with nothing to show refuses', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('panel_show', { panel: 'effects' }))
    expect(await page.evaluate(shownPanel)).toBe('effects')
    await page.evaluate(() => window.svgEditor.commands.run('panel_effects'))
    expect(await page.evaluate(() => document.querySelector('.svg_editor').classList.contains('open'))).toBe(false)
    expect(await page.evaluate(() => { try { window.svgEditor.commands.run('panel_align'); return 'ran' } catch (e) { return e.code } })).toBe('disabled')
    await page.evaluate(() => window.svgEditor.commands.run('history_show'))
    expect(await page.evaluate(shownPanel)).toBe('history')
  })

  test('the panel last open comes back after a reload', async ({ page }) => {
    await openPanel(page, 'effects')
    await page.reload()
    await page.waitForFunction(() => window.svgEditor?.rightPanel?.sections)
    expect(await page.evaluate(shownPanel)).toBe('effects')
  })

  test('a header folds its section; the fold survives a reload', async ({ page }) => {
    await page.evaluate(addRect)
    await openPanel(page, 'appearance')
    await page.locator('#sidepanel_stroke > .sidepanel_section_label').click()
    expect(await page.evaluate(() => document.querySelector('#sidepanel_stroke').classList.contains('folded'))).toBe(true)
    expect(await page.locator('#stroke_style').isVisible()).toBe(false)
    await page.reload()
    await page.waitForFunction(() => window.svgEditor?.rightPanel?.sections)
    await page.evaluate(() => window.svgEditor.rightPanel.toggleSidePanel(true))
    expect(await page.evaluate(() => document.querySelector('#sidepanel_stroke').classList.contains('folded'))).toBe(true)
    await page.locator('#sidepanel_stroke > .sidepanel_section_label').press('Enter')
    expect(await page.evaluate(() => document.querySelector('#sidepanel_stroke').classList.contains('folded'))).toBe(false)
  })

  test('an extension section folds too, and a search result opens its panel and unfolds the section', async ({ page }) => {
    await page.evaluate(addRect)
    await openPanel(page)
    await page.locator('#corner_panel > .sidepanel_section_label').click()
    expect(await page.evaluate(() => document.querySelector('#corner_panel').classList.contains('folded'))).toBe(true)
    await openPanel(page, 'appearance')
    await page.locator('#sidepanel_stroke > .sidepanel_section_label').click()
    // from another panel: the result is in Appearance
    await openPanel(page, 'effects')
    await page.evaluate(() => window.svgEditor.rightPanel.reveal(document.querySelector('#stroke_style')))
    expect(await page.evaluate(shownPanel)).toBe('appearance')
    expect(await page.evaluate(() => document.querySelector('#sidepanel_stroke').classList.contains('folded'))).toBe(false)
    expect(await page.locator('#stroke_style').isVisible()).toBe(true)
  })

  test('the old tab names open the Properties panel, and effects opens Effects', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.rightPanel.activateTab('layers'))
    await page.evaluate(() => window.svgEditor.rightPanel.activateTab('design'))
    expect(await page.evaluate(shownPanel)).toBe('properties')
    await page.evaluate(() => window.svgEditor.rightPanel.activateTab('effects'))
    expect(await page.evaluate(shownPanel)).toBe('effects')
  })
})
