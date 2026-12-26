import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// What another file or a clipboard may bring in: its look comes with it, its scripts do not.

test.describe('foreign content', () => {
  test.beforeEach(async ({ page }) => { await visitAndApproveStorage(page) })

  test('a paste of clipboard data carries no script or event handler into the drawing', async ({ page }) => {
    const out = await page.evaluate(() => {
      window.__ran = false
      window.svgEditor.svgCanvas.pasteElements('in_place', undefined, undefined, [{
        element: 'g',
        attr: { id: 'g1', onclick: 'window.__ran = true' },
        children: [
          { element: 'rect', attr: { id: 'r1', x: '10', y: '10', width: '20', height: '20', onload: 'window.__ran = true' }, children: [] },
          { element: 'script', attr: { id: 's1' }, children: ['window.__ran = true'] },
          { element: 'a', attr: { id: 'a1', href: ' javascript:window.__ran = true' }, children: [{ element: 'set', attr: { id: 't1', attributeName: 'href', to: 'javascript:1' }, children: [] }] }
        ]
      }])
      const content = document.getElementById('svgcontent')
      return { html: content.innerHTML, rects: content.querySelectorAll('rect').length, ran: window.__ran }
    })
    expect(out.ran).toBe(false)
    expect(out.rects).toBe(1)
    expect(out.html).not.toMatch(/script|onload|onclick|javascript|<set/i)
  })

  test('an editable import keeps the paint the file sets on its root', async ({ page }) => {
    // an icon-set file: outlines only, the paint said once on the <svg>
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke="#ff0000" stroke-width="2"><path d="M2 2 L22 2 L12 20"/><path d="M4 4 L8 8" stroke="#0000ff"/></svg>'
    const one = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" style="fill: none; stroke: #00ff00"><path d="M2 2 L22 2 L12 20"/></svg>'
    const paint = async (editableSvg) => {
      await page.evaluate((editableSvg) => {
        window.svgEditor.svgCanvas.clear()
        window.svgEditor.leftPanel.handleImageImport(new CustomEvent('change', { detail: { trigger: 'ok', href: 'data:,', editableSvg } }))
      }, editableSvg)
      await expect(page.locator('#svgcontent path').first()).toBeAttached()
      return page.evaluate(() => [...document.querySelectorAll('#svgcontent path')].map((p) => `${getComputedStyle(p).fill} ${getComputedStyle(p).stroke}`))
    }
    expect(await paint(icon)).toEqual(['none rgb(255, 0, 0)', 'none rgb(0, 0, 255)'])
    expect(await paint(one)).toEqual(['none rgb(0, 255, 0)'])
  })
})
