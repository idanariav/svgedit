import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A `<text>` made elsewhere holds inline runs (characters beside `<tspan>`s, spans placed side by side or by `dy`), which
// are not the editor's one-`<tspan>`-per-row storage. Editing such a text must never lose or restack what it says; and the
// editor's own rows must follow the X / Y fields and the alignment.
test.describe('Text with inline runs', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <text id="mix" x="100" y="80" font-size="20">Hello <tspan fill="#ff0000">red</tspan> world</text>
        <text id="side" x="100" y="160" font-size="20"><tspan x="100" y="160">first </tspan><tspan x="180" y="160">second</tspan></text>
        <text id="dy" x="100" y="240" font-size="20"><tspan x="100">first</tspan><tspan x="100" dy="1.2em">second</tspan></text>
        <text id="rows" x="100" y="340" font-size="20"><tspan x="100" y="340">one</tspan><tspan x="100" y="364">two</tspan></text>
      </g>
    </svg>`)
  })

  /** Run `code` with `c` (the canvas), `el(id)` and `select(id)`; `read(id)` is what the text says and where. */
  const run = (page, code) => page.evaluate((body) => {
    const c = window.svgEditor.svgCanvas
    const el = (id) => document.getElementById(id)
    const select = (id) => { c.clearSelection(); c.addToSelection([el(id)], true) }
    const read = (id) => ({
      content: c.getTextWithNewlines(el(id)),
      drawn: el(id).textContent,
      spans: [...el(id).querySelectorAll('tspan')].map((s) => [s.getAttribute('x'), s.getAttribute('y'), s.getAttribute('dy'), s.textContent]),
      red: [...el(id).querySelectorAll('[fill="#ff0000"]')].map((s) => s.textContent)
    })
    // eslint-disable-next-line no-new-func
    return new Function('c', 'el', 'select', 'read', body)(c, el, select, read)
  }, code)

  test('a font size change keeps every character, and undo restores the text exactly', async ({ page }) => {
    const out = await run(page, `select('mix'); const before = el('mix').outerHTML; c.setFontSize(30)
      const after = read('mix'); c.undoMgr.undo(); return { before, after, undone: el('mix').outerHTML }`)
    expect(out.after.content).toBe('Hello red world')
    expect(out.after.drawn).toBe('Hello red world')
    expect(out.after.red).toEqual(['red'])
    expect(out.undone).toBe(out.before)
  })

  test('typing in it edits the whole text, not one span', async ({ page }) => {
    await run(page, "select('mix'); c.textActions.start(el('mix'))")
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('text')
    expect(await page.locator('#text').inputValue()).toBe('Hello red world')
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await page.keyboard.press('Escape')
    const after = await run(page, "return read('mix')")
    expect(after.drawn).toBe('Hello red world!')
    expect(after.red).toEqual(['red'])
  })

  test('a weight for the whole text, and a text box, keep it all', async ({ page }) => {
    const bold = await run(page, "select('mix'); c.setTextStyle({ 'font-weight': '700' }); return read('mix')")
    expect(bold.drawn).toBe('Hello red world')
    const area = await run(page, "select('mix'); c.makeAreaText(); return read('mix')")
    expect(area.content).toBe('Hello red world')
    expect(area.red).toEqual(['red'])
  })

  test('spans placed side by side stay one line, where they are', async ({ page }) => {
    const out = await run(page, "select('side'); c.setFontSize(30); return read('side')")
    expect(out.content).toBe('first second')
    expect(out.spans.map((s) => s.slice(0, 2))).toEqual([['100', '160'], ['180', '160']])
  })

  test('rows placed by dy are rows, and a rewrite does not add the dy to the new position', async ({ page }) => {
    const sized = await run(page, "select('dy'); c.setFontSize(30); return read('dy')")
    expect(sized.content).toBe('first\nsecond')
    expect(sized.spans.map((s) => s[2])).toEqual([null, '1.2em'])
    const spaced = await run(page, "select('dy'); c.setTextSpacing('leading', 2); return read('dy')")
    expect(spaced.spans.map((s) => s.slice(1, 3))).toEqual([['240', null], ['300', null]])
  })

  test('retyping a title placed by dy leaves it where it was', async ({ page }) => {
    // the shape of titles made elsewhere: one span holding the whole text, offset from the text's own y
    await run(page, "el('dy').innerHTML = '<tspan x=\"130\" dy=\"42\">Judgement</tspan>'")
    const at = () => run(page, "const b = el('dy').getBBox(); return [Math.round(b.x), Math.round(b.y)]")
    const before = await at()
    await run(page, "select('dy'); c.textActions.start(el('dy'))")
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('text')
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await page.keyboard.press('Escape')
    expect(await run(page, "return el('dy').textContent")).toBe('Judgement!')
    const after = await at()
    expect(after[1]).toBe(before[1])
  })

  test('X and Y move every row with the text, in one step', async ({ page }) => {
    for (const [id, xs] of [['rows', ['200', '200']], ['side', ['200', '280']]]) {
      const out = await run(page, `select('${id}'); const before = el('${id}').outerHTML; const n = c.undoMgr.getUndoStackSize()
        c.changeSelectedAttribute('x', 200); const after = read('${id}'); const steps = c.undoMgr.getUndoStackSize() - n
        c.undoMgr.undo(); return { before, after, steps, undone: el('${id}').outerHTML }`)
      expect(out.after.spans.map((s) => s[0])).toEqual(xs)
      expect(out.steps).toBe(1)
      expect(out.undone).toBe(out.before)
    }
    const y = await run(page, "select('rows'); c.changeSelectedAttribute('y', 400); return read('rows')")
    expect(y.spans.map((s) => s[1])).toEqual(['400', '424'])
  })

  test('changing the alignment keeps a first-line indent on the new anchor', async ({ page }) => {
    const out = await run(page, "select('rows'); c.setTextSpacing('indent', 2); c.setTextAnchor('middle'); return read('rows')")
    expect(out.spans.map((s) => s[0])).toEqual(['120', '120'])
  })
})
