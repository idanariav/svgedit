import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// An edit that needs a shape to be a <path> (Live Corners, live effects, text on path, Convert to Path) changes the
// element's tag, never which object it is: its id (so <use> clones and other references keep working), its name and
// description, and its other attributes stay. And the live corners it gets survive a save and a reload.
test.describe('a shape that becomes a path stays the same object', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <rect id="box" class="hero" x="100" y="100" width="200" height="100" fill="#cccccc" stroke="#000000"><title>Button</title><desc>The main one</desc></rect>
        <use id="copy" href="#box" x="0" y="150"/>
        <text id="label" x="20" y="30">hello</text>
      </g>
    </svg>`)
  })

  const conversions = {
    'Live Corners': (c, box) => { c.selectOnly([box], true); c.applyCornerRadius(10) },
    'a live effect': (c, box) => { c.selectOnly([box], true); c.applyLiveEffects([{ name: 'roundCorners', params: {} }]) },
    'Convert to Path': (c, box) => { c.selectOnly([box], true); c.convertToPath(box) },
    'text on path': (c, box) => { c.selectOnly([document.getElementById('label'), box], true); c.attachTextToPath() }
  }

  for (const [name, convert] of Object.entries(conversions)) {
    test(`${name} keeps the id, class, name, description and references`, async ({ page }) => {
      const kept = () => page.evaluate(() => {
        const el = document.getElementById('box')
        return el && {
          tag: el.tagName,
          class: el.getAttribute('class'),
          title: el.querySelector(':scope > title')?.textContent ?? null,
          desc: el.querySelector(':scope > desc')?.textContent ?? null,
          broken: window.svgEditor.svgCanvas.checkDrawing().map((f) => f.code)
        }
      })
      await page.evaluate(`(${convert})(window.svgEditor.svgCanvas, document.getElementById('box'))`)
      const same = { class: 'hero', title: 'Button', desc: 'The main one', broken: [] }
      expect(await kept()).toEqual({ tag: 'path', ...same })
      // no selector stays on the node that was replaced, which had the same id
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.selectorManager.selectors
        .filter((sel) => sel.locked && !sel.selectedElement.isConnected).length)).toBe(0)
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect(await kept()).toEqual({ tag: 'rect', ...same })
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
      expect(await kept()).toEqual({ tag: 'path', ...same })
    })
  }
})

test.describe('live corners after a save and a reload', () => {
  // The saver rounds to 2 decimals: a 90° corner arc can then measure a hair over 90°.
  for (const [what, d, radius] of [
    ['a diamond', 'M420,240 L320,340 L220,240 L320,140 Z', 8],
    ['a diamond with a fractional radius', 'M420,240 L320,340 L220,240 L320,140 Z', 7.3]
  ]) {
    test(`${what} keeps its radius editable`, async ({ page }) => {
      await visitAndApproveStorage(page)
      await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title><path id="p" d="${d}" fill="#cccccc"/></g></svg>`)
      const spec = await page.evaluate((r) => {
        const c = window.svgEditor.svgCanvas
        c.selectOnly([document.getElementById('p')], true)
        c.applyCornerRadius(r)
        c.setSvgString(c.getSvgString())
        c.selectOnly([document.getElementById('p')], true) // the panel checks the corners on selection
        return document.getElementById('p').getAttribute('se:corner-radius')
      }, radius)
      expect(spec).toBe(String(radius))
    })
  }
})
