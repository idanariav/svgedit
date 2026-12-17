import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The Properties panel (RightPanel.html, panelSections.ts): one scroll of sections in a fixed order of slots, named by a
// header; with nothing selected it shows the document. A section header folds its section, the folds survive a reload,
// and a search result unfolds the section it lands in.

/** In the page: the visible sections of the Properties tab, by header text, "(f)" when folded. */
const sections = () => [...document.querySelectorAll('#tab_properties .props_slot > *')]
  .filter((s) => s.offsetParent)
  .map((s) => (s.querySelector('.sidepanel_section_label, #color_shift_label, .fx_disclosure')?.firstChild?.textContent ?? s.id).trim() +
    (s.classList.contains('folded') ? ' (f)' : ''))

const addRect = () => {
  const c = window.svgEditor.svgCanvas
  c.selectOnly([c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { id: 'r1', x: 100, y: 100, width: 150, height: 100 } })])
}

test.describe('Properties panel', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.rightPanel.toggleSidePanel(true))
  })

  test('three tabs; nothing selected shows the document, whose size field resizes the canvas', async ({ page }) => {
    expect(await page.evaluate(() => [...document.querySelectorAll('.sidepanel_tab')].map((b) => b.textContent))).toEqual(['Properties', 'Layers', 'History'])
    expect(await page.textContent('#props_kind')).toBe('Document')
    // Recolor shows with nothing selected: it recolors the whole drawing then
    expect(await page.evaluate(sections)).toEqual(['Document', 'Stroke & Blending', 'Recolor'])
    await page.evaluate(() => {
      const w = document.querySelector('#doc_width')
      w.value = 800
      w.dispatchEvent(new Event('change'))
    })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getResolution().w)).toBe(800)
  })

  test('a rectangle: named, its sections in slot order (shape, appearance, effects, actions, identity)', async ({ page }) => {
    await page.evaluate(addRect)
    expect(await page.textContent('#props_kind')).toBe('Rectangle')
    const names = await page.evaluate(sections)
    const at = (name) => names.findIndex((n) => n.startsWith(name))
    for (const name of ['Transform', 'Rectangle', 'Corner style', 'Stroke & Blending', 'Blur', 'Drop Shadow', 'Glow', 'Clip & Mask', 'Object', 'Identity']) {
      expect(at(name), `${name} in ${names}`).toBeGreaterThan(-1)
    }
    expect(at('Transform')).toBeLessThan(at('Rectangle'))
    expect(at('Rectangle')).toBeLessThan(at('Stroke & Blending'))
    expect(at('Stroke & Blending')).toBeLessThan(at('Blur'))
    expect(at('Drop Shadow')).toBeLessThan(at('Glow'))
    expect(at('Clip & Mask')).toBeLessThan(at('Object'))
    expect(at('Object')).toBeLessThan(at('Identity'))
    expect(names).toContain('Layout (f)')

    // two objects
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'ellipse', curStyles: true, attr: { id: 'e1', cx: 300, cy: 300, rx: 40, ry: 30 } })
      c.selectOnly([document.getElementById('r1'), document.getElementById('e1')])
    })
    expect(await page.textContent('#props_kind')).toBe('2 objects')
    expect(await page.evaluate(sections)).toContain('Combine')
  })

  test('a header folds its section; the fold survives a reload', async ({ page }) => {
    await page.evaluate(addRect)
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

  test('an extension section folds too, and a search result unfolds the section it lands in', async ({ page }) => {
    await page.evaluate(addRect)
    await page.locator('#corner_panel > .sidepanel_section_label').click()
    expect(await page.evaluate(() => document.querySelector('#corner_panel').classList.contains('folded'))).toBe(true)
    await page.locator('#sidepanel_stroke > .sidepanel_section_label').click()
    await page.evaluate(() => window.svgEditor.rightPanel.reveal(document.querySelector('#stroke_style')))
    expect(await page.evaluate(() => document.querySelector('#sidepanel_stroke').classList.contains('folded'))).toBe(false)
    expect(await page.locator('#stroke_style').isVisible()).toBe(true)
  })

  test('the old tab names still open the Properties tab', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.rightPanel.activateTab('layers'))
    await page.evaluate(() => window.svgEditor.rightPanel.activateTab('effects'))
    expect(await page.evaluate(() => document.querySelector('#tab_properties').classList.contains('active'))).toBe(true)
  })
})
