import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// The spaces inside a text are content: a save and a reopen must not change what it says.
test.describe('Text whitespace survives save and reopen', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, '<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title></g></svg>')
  })

  const reopen = (page) => page.evaluate(() => {
    const canvas = window.svgEditor.svgCanvas
    canvas.setSvgString(canvas.getSvgString())
  })
  const content = (page) => page.evaluate(() => {
    const c = window.svgEditor.svgCanvas
    return [...c.getSvgContent().querySelectorAll('text')].map((t) => c.getTextWithNewlines(t))
  })
  const typeText = async (page, lines) => {
    await page.evaluate(() => window.svgEditor.commands.run('tool_text'))
    await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'click', x: 200, y: 200 }]))
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('text')
    for (const [i, line] of lines.entries()) {
      if (i) await page.keyboard.press('Shift+Enter')
      await page.keyboard.type(line)
    }
  }
  const leave = async (page) => {
    await page.keyboard.press('Enter')
    await page.evaluate(() => window.svgEditor.commands.run('tool_select'))
  }

  test('a bolded word keeps the spaces around it', async ({ page }) => {
    await typeText(page, ['one two three'])
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft')
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft')
    await page.evaluate(() => window.svgEditor.commands.run('tool_bold'))
    await leave(page)
    expect(await content(page)).toEqual(['one two three'])
    await reopen(page)
    expect(await content(page)).toEqual(['one two three'])
  })

  test('indented and space-padded rows keep their spaces', async ({ page }) => {
    await typeText(page, ['  indented', 'trailing  ', 'end'])
    await leave(page)
    await reopen(page)
    expect(await content(page)).toEqual(['  indented\ntrailing  \nend'])
  })

  const saved = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
  const load = (page, body) => setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>Layer 1</title>${body}</g></svg>`)

  test('a duplicate, an undo and a redo of a styled text keep its spaces', async ({ page }) => {
    await load(page, '<text id="t" x="100" y="100" xml:space="preserve"><tspan x="100" y="100">a <tspan font-weight="bold">b</tspan> <tspan font-style="italic">c</tspan></tspan></text>')
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent text')], true)
      window.svgEditor.commands.run('tool_clone')
    })
    expect(await content(page)).toEqual(['a b c', 'a b c'])
    await page.evaluate(() => { window.svgEditor.svgCanvas.undoMgr.undo(); window.svgEditor.svgCanvas.undoMgr.redo() })
    await reopen(page)
    expect(await content(page)).toEqual(['a b c', 'a b c'])
  })

  test('text on a path, an area text and a run of spaces survive two saves unchanged', async ({ page }) => {
    await load(page, `<path id="p" d="M10 300 L600 300" fill="none" stroke="#000"/>
      <text xml:space="preserve"><textPath href="#p">  along   the path </textPath></text>
      <text x="50" y="50" xml:space="preserve" xmlns:se="http://svg-edit.googlecode.com" se:wrap-width="90"><tspan x="50" y="50">words that wrap onto</tspan></text>
      <text x="50" y="200" xml:space="preserve">a     b</text>`)
    await reopen(page)
    const first = await saved(page)
    await reopen(page)
    expect(await saved(page)).toBe(first)
    expect(await content(page)).toEqual(['  along   the path ', 'words that wrap onto', 'a     b'])
  })

  test('a pretty-printed text from another program loads without its indentation and keeps its word spaces', async ({ page }) => {
    await load(page, `<text x="10" y="20">
        Hello <tspan fill="red">big</tspan> world
      </text>
      <text x="10" y="60">
        <tspan x="10" y="60">first</tspan>
        <tspan x="10" y="80">second</tspan>
      </text>
      <text x="10" y="120" xml:space="preserve">
        <tspan x="10" y="120">kept </tspan>
      </text>`)
    const out = (await saved(page)).replace(/ id="svg_[0-9]+"/g, '')
    expect(out).toContain('>Hello <tspan fill="red">big</tspan> world</text>')
    expect(out).toContain('>first</tspan><tspan x="10" y="80">second</tspan></text>')
    expect(out).toContain('>kept </tspan></text>')
  })
})
