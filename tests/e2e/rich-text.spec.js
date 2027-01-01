import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Rich text: the characters selected while a text is edited take their own style (styled runs, `text-runs.ts`); the
// rest of the text keeps the style of the `<text>`. Spacing (leading, paragraph space, indent) and the box (inset,
// columns, fit) are `se:` attributes. All of it is plain SVG tspans, and one undo step each.
test.describe('Rich text', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.svgCanvas.getCurConfig().smartSnapping = false
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title><rect id="anchor" x="10" y="10" width="20" height="20" fill="#cccccc"/></g>
    </svg>`)
  })

  const pointer = (page, specs) => page.evaluate((s) => window.svgEditor.automation.pointer(s), specs)
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const undo = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
  const redo = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.redo())
  const editBufferFocused = (page) => expect.poll(() => page.evaluate(() =>
    document.activeElement?.id === 'text' && window.svgEditor.svgCanvas.getMode() === 'textedit' && Boolean(document.querySelector('#svgcontent text'))
  )).toBe(true)

  /** Place point text with the Text tool, type `value`, and stay in edit mode. */
  const typeText = async (page, value) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_text'))
    await pointer(page, [{ kind: 'click', x: 200, y: 200 }])
    await editBufferFocused(page)
    const lines = value.split('\n')
    for (const [i, line] of lines.entries()) {
      if (i) await page.keyboard.press('Shift+Enter')
      await page.keyboard.type(line)
    }
  }
  const leaveEdit = async (page) => {
    await page.keyboard.press('Enter')
    await page.evaluate(() => window.svgEditor.commands.run('tool_select'))
    await expect.poll(() => page.evaluate(() => window.svgEditor.svgCanvas.gesture.pendingNewElement === null)).toBe(true)
  }
  const selectText = (page) => page.evaluate(() => {
    window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent text')], true)
  })
  const runs = (page) => page.evaluate(() => {
    const t = document.querySelector('#svgcontent text')
    return [...t.querySelectorAll('tspan tspan')].map((s) => ({ text: s.textContent, weight: s.getAttribute('font-weight'), fill: s.getAttribute('fill') }))
  })
  const rowYs = (page) => page.evaluate(() => [...document.querySelectorAll('#svgcontent text > tspan')].map((s) => Number(s.getAttribute('y'))))

  test('bold on the selected characters styles only them, in one undo step', async ({ page }) => {
    await typeText(page, 'hello world')
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
    const before = await undoSize(page)
    await page.evaluate(() => window.svgEditor.commands.run('tool_bold'))
    expect(await runs(page)).toEqual([{ text: 'world', weight: 'bold', fill: null }])
    // still editing: the range was styled, not the whole text
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('textedit')
    await leaveEdit(page)
    expect(await page.evaluate(() => document.querySelector('#svgcontent text').getAttribute('font-weight'))).toBeNull()
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getTextWithNewlines(document.querySelector('#svgcontent text')))).toBe('hello world')
    expect(await undoSize(page)).toBeGreaterThan(before)
    // the style was the last step: one undo puts the characters back, one redo styles them again
    await undo(page)
    expect(await runs(page)).toEqual([])
    await redo(page)
    expect(await runs(page)).toEqual([{ text: 'world', weight: 'bold', fill: null }])
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  test('typing inside a styled run continues its style', async ({ page }) => {
    await typeText(page, 'hello world')
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextStyle({ fill: '#ff0000' }))
    await page.keyboard.press('ArrowRight') // collapses to the end of the styled word
    await page.keyboard.type('!!')
    await leaveEdit(page)
    expect((await runs(page)).map((r) => [r.text, r.fill])).toEqual([['world!!', '#ff0000']])
  })

  test('styling the whole text clears the overrides of its characters', async ({ page }) => {
    await typeText(page, 'hello world')
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextStyle({ 'font-weight': '300' }))
    await leaveEdit(page)
    await selectText(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextStyle({ 'font-weight': '700' }))
    expect(await runs(page)).toEqual([])
    expect(await page.evaluate(() => document.querySelector('#svgcontent text').getAttribute('font-weight'))).toBe('700')
  })

  test('mixed styles survive save and load, and the panel reads the range', async ({ page }) => {
    await typeText(page, 'hello world')
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextStyle({ 'font-weight': '800', 'font-feature-settings': '"smcp" 1' }))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getTextStyle('font-weight'))).toBe('800')
    await leaveEdit(page)
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    expect(svg).toContain('font-weight="800"')
    expect(svg).toContain('font-feature-settings')
    await setSvgSource(page, svg)
    expect(await runs(page)).toEqual([{ text: 'world', weight: '800', fill: null }])
    expect(await page.evaluate(() => document.querySelector('#svgcontent text tspan tspan').getAttribute('style'))).toContain('smcp')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  test('leading and paragraph space move the rows; one undo step each', async ({ page }) => {
    await typeText(page, 'one\ntwo\nthree')
    await leaveEdit(page)
    await selectText(page)
    const size = await page.evaluate(() => Number(document.querySelector('#svgcontent text').getAttribute('font-size')))
    const [y0] = await rowYs(page)
    expect(await rowYs(page)).toEqual([y0, y0 + 1.2 * size, y0 + 2.4 * size].map((n) => expect.closeTo(n, 5)))
    const steps = await undoSize(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextSpacing('leading', 2))
    expect(await undoSize(page)).toBe(steps + 1)
    expect(await rowYs(page)).toEqual([y0, y0 + 2 * size, y0 + 4 * size].map((n) => expect.closeTo(n, 5)))
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextSpacing('para-space', 1))
    expect(await rowYs(page)).toEqual([y0, y0 + 3 * size, y0 + 6 * size].map((n) => expect.closeTo(n, 5)))
    await undo(page)
    await undo(page)
    expect(await rowYs(page)).toEqual([y0, y0 + 1.2 * size, y0 + 2.4 * size].map((n) => expect.closeTo(n, 5)))
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  test('double-click selects a word, triple-click the paragraph', async ({ page }) => {
    await typeText(page, 'alpha beta gamma delta epsilon zeta\nsecond line')
    // the middle of "gamma" on screen (away from the selection grips at the ends)
    const target = await page.evaluate(() => {
      const t = document.querySelector('#svgcontent text')
      const a = t.getStartPositionOfChar(13)
      const b = t.getEndPositionOfChar(13)
      const pt = new DOMPoint((a.x + b.x) / 2, a.y - 5).matrixTransform(t.getScreenCTM())
      return { x: pt.x, y: pt.y }
    })
    const selection = () => page.evaluate(() => [document.getElementById('text').selectionStart, document.getElementById('text').selectionEnd])
    await page.mouse.dblclick(target.x, target.y)
    expect(await selection()).toEqual([11, 16])
    await page.waitForTimeout(500) // presses further apart than a multi-press are a new count
    await page.mouse.click(target.x, target.y, { clickCount: 3 }) // presses once for each count up to three
    expect(await selection()).toEqual([0, 35])
  })
})

test.describe('Area text box options', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">
      <g class="layer"><title>Layer 1</title>
        <text id="t" x="100" y="120" font-size="20" se:wrap-width="300" se:wrap-height="120">one two three four five six seven eight nine ten one two three four five six seven eight nine ten one two three four five six seven eight nine ten</text>
      </g>
    </svg>`)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const t = document.getElementById('t')
      c.setMultilineText(t, c.getTextWithNewlines(t))
      c.selectOnly([t], true)
    })
  })

  const info = (page) => page.evaluate(() => {
    const t = document.getElementById('t')
    return { rows: [...t.querySelectorAll(':scope > tspan')].map((s) => ({ x: Number(s.getAttribute('x')), y: Number(s.getAttribute('y')), text: s.textContent })) }
  })

  test('columns flow the rows across the box; Fit and Auto-size set its height', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextSpacing('columns', 2))
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextSpacing('gutter', 20))
    const cols = await info(page)
    const xs = [...new Set(cols.rows.map((r) => r.x))]
    expect(xs.length).toBe(2)
    expect(xs[1] - xs[0]).toBeCloseTo((300 - 20) / 2 + 20, 0)
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextSpacing('columns', 1))
    await page.evaluate(() => window.svgEditor.commands.run('tool_text_fit_box'))
    const h = await page.evaluate(() => Number(document.getElementById('t').getAttributeNS('http://svg-edit.googlecode.com', 'wrap-height')))
    const rows = (await info(page)).rows.length
    expect(h).toBeCloseTo(Math.ceil(rows * 24), 0)
    await page.evaluate(() => window.svgEditor.commands.run('tool_text_autosize'))
    expect(await page.evaluate(() => document.getElementById('t').getAttributeNS('http://svg-edit.googlecode.com', 'wrap-height'))).toBeNull()
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  test('a box the text does not fit in shows an overflow mark, until the box is made to fit', async ({ page }) => {
    const mark = () => page.evaluate(() => {
      const m = document.querySelector('[id^="selectedOverflow"]')
      return Boolean(m) && m.getAttribute('display') !== 'none'
    })
    // headroom for a machine with wider fonts, where the text takes more rows than the fixture's box holds
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.changeSelectedAttribute('se:wrap-height', 400, [document.getElementById('t')])
      c.selectorManager.requestSelector(document.getElementById('t')).resize()
    })
    expect(await mark()).toBe(false)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.changeSelectedAttribute('se:wrap-height', 40, [document.getElementById('t')])
      c.selectorManager.requestSelector(document.getElementById('t')).resize()
    })
    expect(await mark()).toBe(true)
    await page.evaluate(() => window.svgEditor.commands.run('tool_text_fit_box'))
    await page.evaluate(() => window.svgEditor.svgCanvas.selectorManager.requestSelector(document.getElementById('t')).resize())
    expect(await mark()).toBe(false)
  })

  test('an inset keeps the box where it is and narrows the text', async ({ page }) => {
    const before = await page.evaluate(() => { const b = window.svgEditor.svgCanvas.getBBox(document.getElementById('t')); return { x: b.x, y: b.y, w: b.width } })
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextSpacing('inset', 12))
    const after = await page.evaluate(() => { const b = window.svgEditor.svgCanvas.getBBox(document.getElementById('t')); return { x: b.x, y: b.y, w: b.width } })
    expect(after.x).toBeCloseTo(before.x, 1)
    expect(after.y).toBeCloseTo(before.y, 1)
    expect(after.w).toBeCloseTo(before.w, 1)
    const rows = (await info(page)).rows
    expect(rows[0].x).toBeCloseTo(before.x + 12, 1)
  })
})

test.describe('Typing in a text', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title></g></svg>')
  })

  const place = async (page) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_text'))
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 200, y: 200 }]))
    await expect.poll(() => page.evaluate(() => document.activeElement?.id === 'text' && window.svgEditor.svgCanvas.getMode() === 'textedit')).toBe(true)
  }
  const content = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getTextWithNewlines(document.querySelector('#svgcontent text')))

  test('Escape finishes editing and keeps the text', async ({ page }) => {
    await place(page)
    await page.keyboard.type('kept')
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select')
    expect(await content(page)).toBe('kept')
  })

  test('a text left empty is discarded when editing ends', async ({ page }) => {
    await place(page)
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent text').length)).toBe(0)
  })

  test('with the preference, Enter adds a row and Shift+Enter finishes', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.configObj.pref('text_enter_newline', true, true))
    await place(page)
    await page.keyboard.type('one')
    await page.keyboard.press('Enter')
    await page.keyboard.type('two')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('textedit')
    await page.keyboard.press('Shift+Enter')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getMode())).toBe('select')
    expect(await content(page)).toBe('one\ntwo')
  })
})

test.describe('Text on a path', () => {
  const undo = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
  test('Flip puts the text on the other side by running the rail the other way, in one undo step', async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
      <g class="layer"><title>L</title>
        <path id="rail" d="M 50 200 L 350 200" fill="none" stroke="#000"/>
        <text id="t" font-size="20"><textPath href="#rail" xlink:href="#rail" startOffset="0%">along</textPath></text>
      </g></svg>`)
    const d = () => page.evaluate(() => document.getElementById('rail').getAttribute('d'))
    const before = await d()
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('t')], true)
      window.svgEditor.commands.run('tool_text_path_flip')
    })
    const after = await d()
    expect(after).not.toBe(before)
    expect(after.replace(/[^0-9. ]/g, ' ').trim().split(/\s+/).slice(0, 2)).toEqual(['350', '200'])
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    await undo(page)
    expect(await d()).toBe(before)
  })
})

test.describe('Text on a path: start handle', () => {
  test('dragging the handle along the rail moves where the text starts, in one undo step', async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
      <g class="layer"><title>L</title>
        <path id="rail" d="M 50 200 L 450 200" fill="none" stroke="#000"/>
        <text id="t" font-size="20"><textPath href="#rail" xlink:href="#rail" startOffset="0%">along</textPath></text>
      </g></svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('t')], true))
    const box = await page.evaluate(() => {
      const h = document.getElementById('selectorTextPathHandle')
      if (!h || h.getAttribute('display') === 'none') return null
      const r = h.getBoundingClientRect()
      const root = document.getElementById('rail').getScreenCTM()
      const end = new DOMPoint(250, 200).matrixTransform(root)
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, tx: end.x, ty: end.y }
    })
    expect(box).not.toBeNull()
    await page.mouse.move(box.x, box.y)
    await page.mouse.down()
    await page.mouse.move((box.x + box.tx) / 2, box.ty, { steps: 4 })
    await page.mouse.move(box.tx, box.ty, { steps: 4 })
    await page.mouse.up()
    const offset = () => page.evaluate(() => parseFloat(document.querySelector('#t textPath').getAttribute('startOffset')))
    expect(await offset()).toBeGreaterThan(40)
    expect(await offset()).toBeLessThan(60)
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await offset()).toBe(0)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })
})

test.describe('Text tool on a path', () => {
  test('a press on an unfilled path puts the typed text on it, starting near the press', async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>L</title><path id="rail" d="M 50 200 L 450 200" fill="none" stroke="#000" stroke-width="4"/></g></svg>`)
    await page.evaluate(() => window.svgEditor.commands.run('tool_text'))
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 250, y: 200 }]))
    await expect.poll(() => page.evaluate(() => document.activeElement?.id === 'text' && window.svgEditor.svgCanvas.getMode() === 'textedit')).toBe(true)
    await page.keyboard.type('along')
    await page.keyboard.press('Escape')
    const r = await page.evaluate(() => {
      const tp = document.querySelector('#svgcontent text textPath')
      return { text: tp?.textContent, offset: parseFloat(tp?.getAttribute('startOffset') ?? ''), href: tp?.getAttribute('href') }
    })
    expect(r.text).toBe('along')
    expect(r.href).toBe('#rail')
    expect(r.offset).toBeGreaterThan(40)
    expect(r.offset).toBeLessThan(60)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })
})

test.describe('Fonts', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
      <text id="gone" x="20" y="60" font-size="24" font-family="NoSuchFontXyzzy, serif">lost</text>
      <text id="here" x="20" y="120" font-size="24" font-family="serif">found</text>
    </g></svg>`)
  })
  const note = (page) => page.evaluate(() => {
    const n = document.getElementById('font_missing_note')
    return n && n.style.display !== 'none' ? n.textContent : null
  })

  test('a text in a font this machine lacks says so beside the font picker', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('gone')], true))
    expect(await note(page)).toContain('NoSuchFontXyzzy')
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('here')], true))
    expect(await note(page)).toBeNull()
  })

  test('an embeddable font is saved as @font-face even when it is one of a stack', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.svgCanvas.setEncodableFont('NoSuchFontXyzzy', 'AAAA'))
    const svg = await page.evaluate(() => {
      // the export path (File › Export SVG sets `apply`); a plain save leaves the font bytes to the host's font store
      window.svgEditor.svgCanvas.setSvgOption('apply', true)
      return window.svgEditor.svgCanvas.svgCanvasToString()
    })
    expect(svg).toContain('@font-face{font-family:NoSuchFontXyzzy;')
    expect(svg).toContain('base64,AAAA')
  })
})

// A font picked from the library must be drawn, on the canvas and in the exported file, whatever its name, and the file
// must not grow by another copy of the font every time it is exported and opened again.
test.describe('Embedded fonts', () => {
  const font = readFileSync(join(process.cwd(), 'tests/e2e/fixtures/fonts/inter-latin.woff2')).toString('base64')
  const FAMILY = 'Press Start 2P'

  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
      <text id="t" x="40" y="100" font-size="32" font-family="serif">Hello wWiIlL</text>
    </g></svg>`)
    await page.evaluate(async ([family, b64]) => {
      window.svgEditor.svgCanvas.setEncodableFont(family, b64)
      const face = new FontFace(family, `url(data:font/woff2;base64,${b64})`)
      await face.load()
      document.fonts.add(face)
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('t')], true)
    }, [FAMILY, font])
  })

  const pick = (page) => page.evaluate((family) => {
    document.getElementById('tool_font_library').dispatchEvent(new CustomEvent('font-pick', { detail: { family } }))
  }, FAMILY)
  const exported = (page) => page.evaluate(() => {
    const canvas = window.svgEditor.svgCanvas
    canvas.setSvgOption('apply', true)
    const svg = canvas.svgCanvasToString()
    canvas.setSvgOption('apply', false)
    return svg
  })
  // the families the file's @font-face rules declare, as CSS reads them (a rule CSS rejects declares none)
  const declared = (page, svg) => page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
    const sheet = new CSSStyleSheet()
    sheet.replaceSync([...doc.querySelectorAll('style')].map((s) => s.textContent).join(''))
    return [...sheet.cssRules].map((r) => r.style.getPropertyValue('font-family').replace(/["']/g, ''))
  }, svg)

  test('a family with a digit-led word is drawn, shown in the picker and declared in the export', async ({ page }) => {
    await pick(page)
    const r = await page.evaluate(() => ({
      computed: getComputedStyle(document.getElementById('t')).fontFamily,
      shown: document.getElementById('tool_font_family').value
    }))
    expect(r.computed).toContain(FAMILY)
    expect(r.shown).toBe(FAMILY)
    expect(await declared(page, await exported(page))).toEqual([FAMILY])
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  test('a family read from an old drawing or a class preset is written as CSS reads it', async ({ page }) => {
    const r = await page.evaluate((family) => {
      const canvas = window.svgEditor.svgCanvas
      canvas.setCurText('font_family', family)
      return canvas.getCurText('font_family')
    }, FAMILY)
    expect(r).toBe(`'${FAMILY}'`)
  })

  test('exporting and opening again keeps one copy of the font, and none once it is no longer used', async ({ page }) => {
    await pick(page)
    let svg = await exported(page)
    for (let i = 0; i < 2; i++) {
      await setSvgSource(page, svg)
      svg = await exported(page)
    }
    expect(await declared(page, svg)).toEqual([FAMILY])
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly([document.getElementById('t')], true)
      canvas.setFontFamily('serif')
    })
    const without = await exported(page)
    expect(without).not.toContain('@font-face')
    expect(without).not.toContain('<style')
  })
})

test.describe('Text to outlines', () => {
  const font = readFileSync(join(process.cwd(), 'tests/e2e/fixtures/fonts/inter-latin.woff2')).toString('base64')

  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
      <text id="t" x="40" y="100" font-size="48" font-family="InterTest" fill="#cc0000">Hello fi</text>
    </g></svg>`)
    await page.evaluate(async (b64) => {
      window.svgEditor.svgCanvas.setEncodableFont('InterTest', b64)
      const face = new FontFace('InterTest', `url(data:font/woff2;base64,${b64})`)
      await face.load()
      document.fonts.add(face)
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('t')], true)
    }, font)
  })

  test('replaces the text by a path of the same width and paint, in one undo step', async ({ page }) => {
    const before = await page.evaluate(() => { const b = document.getElementById('t').getBBox(); return { x: b.x, w: b.width } })
    await page.evaluate(() => window.svgEditor.commands.run('tool_text_outlines'))
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('#svgcontent text').length)).toBe(0)
    const r = await page.evaluate(() => {
      const p = document.getElementById('t')
      const b = p.getBBox()
      return { tag: p.tagName, fill: p.getAttribute('fill'), x: b.x, w: b.width, subpaths: (p.getAttribute('d').match(/M/g) ?? []).length }
    })
    expect(r.tag).toBe('path')
    expect(r.fill).toBe('#cc0000')
    expect(r.subpaths).toBeGreaterThan(6)
    // the outlines are as wide as the glyphs were drawn (the text's box includes the first and last glyph's side bearings, the ink does not)
    expect(Math.abs(r.w - before.w)).toBeLessThan(before.w * 0.1)
    expect(Math.abs(r.x - before.x)).toBeLessThan(6)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
    await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
    expect(await page.evaluate(() => document.getElementById('t').tagName)).toBe('text')
  })

  test('the outlines of the text\'s own paint keep its palette link, a run painted otherwise does not', async ({ page }) => {
    await page.evaluate(() => {
      const t = document.getElementById('t')
      t.innerHTML = '<tspan x="40" y="100">Hello <tspan fill="#0000ff">fi</tspan></tspan>'
      t.setAttribute('se:fill-swatch', 'p6')
      window.svgEditor.svgCanvas.selectOnly([t], true)
    })
    await page.evaluate(() => window.svgEditor.commands.run('tool_text_outlines'))
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('#svgcontent text').length)).toBe(0)
    const links = await page.evaluate(() => [...document.querySelectorAll('#t > path')].map((p) => `${p.getAttribute('fill')} ${p.getAttribute('se:fill-swatch')}`).sort())
    expect(links).toEqual(['#0000ff null', '#cc0000 p6'])
  })

  test('keeps the blend mode of the text', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.commands.run('transparency_blend_mode', { mode: 'multiply' }))
    await page.evaluate(() => window.svgEditor.commands.run('tool_text_outlines'))
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('#svgcontent text').length)).toBe(0)
    const r = await page.evaluate(() => ({
      style: document.getElementById('t').getAttribute('style'),
      shown: document.getElementById('blend_mode').value
    }))
    expect(r).toEqual({ style: 'mix-blend-mode: multiply', shown: 'multiply' })
  })

  test('runs with another paint become their own path in a group', async ({ page }) => {
    await page.evaluate(() => {
      const t = document.getElementById('t')
      t.innerHTML = '<tspan x="40" y="100">Hello <tspan fill="#0000ff">fi</tspan></tspan>'
      window.svgEditor.svgCanvas.selectOnly([t], true)
    })
    await page.evaluate(() => window.svgEditor.commands.run('tool_text_outlines'))
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('#svgcontent text').length)).toBe(0)
    const fills = await page.evaluate(() => [...document.querySelectorAll('#t > path')].map((p) => p.getAttribute('fill')).sort())
    expect(fills).toEqual(['#0000ff', '#cc0000'])
  })
})

test.describe('Text styles', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.localStorage.removeItem('svg-edit-class-library')
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
      <text id="a" x="20" y="60" font-size="30" font-weight="700" fill="#aa0000">Head</text>
      <text id="b" x="20" y="140" font-size="16">Body</text>
    </g></svg>`)
  })
  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const attr = (page, id, name) => page.evaluate(([i, n]) => document.getElementById(i).getAttribute(n), [id, name])
  const run = (page, id) => page.evaluate((c) => window.svgEditor.commands.run(c), id)
  const pick = (page, selectId, value) => page.evaluate(([s, v]) => {
    const el = document.getElementById(s)
    el.value = v
    el.dispatchEvent(new CustomEvent('change', { detail: { value: v } }))
  }, [selectId, value])

  test('a paragraph style is made from a text, applied to another, and redefining it moves only what was not overridden', async ({ page }) => {
    await select(page, 'a')
    await page.evaluate(() => { window.sePrompt = async () => 'Head' })
    await run(page, 'tool_para_style_new')
    expect(await attr(page, 'a', 'data-para-style')).toBe('Head')

    await select(page, 'b')
    await pick(page, 'tool_para_style', 'Head')
    expect(await attr(page, 'b', 'font-size')).toBe('30')
    expect(await attr(page, 'b', 'font-weight')).toBe('700')
    expect(await attr(page, 'b', 'data-para-style')).toBe('Head')

    // an override, then cleared by the command
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextStyle({ 'font-size': '50' }))
    expect(await page.evaluate(() => window.svgEditor.commands.isEnabled('tool_para_style_clear'))).toBe(true)
    await run(page, 'tool_para_style_clear')
    expect(await attr(page, 'b', 'font-size')).toBe('30')
    expect(await page.evaluate(() => window.svgEditor.commands.isEnabled('tool_para_style_clear'))).not.toBe(true)

    // b is overridden again; a is redefined: a and the linked-and-equal follow, b's own size stays
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextStyle({ 'font-size': '50' }))
    await select(page, 'a')
    await page.evaluate(() => window.svgEditor.svgCanvas.setTextStyle({ 'font-size': '40' }))
    await run(page, 'tool_para_style_update')
    expect(await attr(page, 'a', 'font-size')).toBe('40')
    expect(await attr(page, 'b', 'font-size')).toBe('50')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })

  test('a character style styles the selected characters only and survives save and load', async ({ page }) => {
    await page.evaluate(() => {
      window.localStorage.setItem('svg-edit-class-library', JSON.stringify([{ name: 'Emph', scope: 'text', kind: 'character', attrs: { 'font-style': 'italic', fill: '#0000ff' } }]))
    })
    await select(page, 'b')
    // a range: put the text in edit mode and select "ody"
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.textActions.start(document.getElementById('b'))
      const ta = document.getElementById('text')
      ta.focus()
      ta.setSelectionRange(1, 4)
      ta.dispatchEvent(new Event('select'))
    })
    await page.evaluate(() => {
      const def = { name: 'Emph', kind: 'character', attrs: { 'font-style': 'italic', fill: '#0000ff' } }
      window.svgEditor.svgCanvas.applyTextStyle(def)
    })
    const run = await page.evaluate(() => {
      const r = document.querySelector('#b tspan tspan')
      return r && { text: r.textContent, link: r.getAttribute('data-text-style'), fill: r.getAttribute('fill') }
    })
    expect(run).toEqual({ text: 'ody', link: 'Emph', fill: '#0000ff' })
    const svg = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    expect(svg).toContain('data-text-style="Emph"')
    await setSvgSource(page, svg)
    expect(await page.evaluate(() => document.querySelector('#b tspan tspan')?.getAttribute('data-text-style'))).toBe('Emph')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.checkDrawing())).toEqual([])
  })
})

test('a family a host sets with a number in its name is one CSS reads', async ({ page }) => {
  await visitAndApproveStorage(page)
  await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title><text id="t" x="100" y="100" font-family="serif">Hi</text></g></svg>')
  const family = await page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    const el = document.getElementById('t')
    c.changeSelectedAttribute('font-family', 'Exo 2', [el])
    return el.getAttribute('font-family')
  })
  expect(family).toBe("'Exo 2'")
})
