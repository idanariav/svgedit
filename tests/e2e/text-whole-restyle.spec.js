import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Restyling a whole text (no characters selected) reaches all of it: the words that had a value of their own too, and a
// text on a path stays on its path.
test.describe('Restyling a whole text', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  const load = async (page, body) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>${body}</g></svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.querySelector('#svgcontent text')], true))
  }
  const WORD = 'font-weight="bold" font-style="italic" fill="#ff0000" font-size="40" text-decoration="underline" font-family="monospace" letter-spacing="5" word-spacing="4" stroke-width="3"'
  const STYLED = `<text id="t1" x="100" y="100" font-size="24" fill="#000000" font-family="serif">hello <tspan ${WORD}>world</tspan></text>`
  const RAIL = '<path id="rail" d="M50 200 L500 200" fill="none" stroke="#000000"/>'

  const state = (page) => page.evaluate(() => {
    const t = document.querySelector('#svgcontent text')
    return {
      words: t.textContent,
      spans: [...t.querySelectorAll('tspan')].map((s) => Object.fromEntries([...s.attributes].map((a) => [a.name, a.value]))),
      onPath: t.querySelector('textPath')?.getAttribute('href') ?? null,
      html: t.outerHTML
    }
  })

  for (const [name, call, attr] of [
    ['bold off', (c) => c.setBold(false), 'font-weight'],
    ['italic off', (c) => c.setItalic(false), 'font-style'],
    ['underline off', (c) => c.removeTextDecoration('underline'), 'text-decoration'],
    ['a new size', (c) => c.setFontSize(12), 'font-size'],
    ['a new family', (c) => c.setFontFamily('sans-serif'), 'font-family'],
    ['letter spacing', (c) => c.setLetterSpacing(1), 'letter-spacing'],
    ['word spacing', (c) => c.setWordSpacing(1), 'word-spacing'],
    ['a new colour', (c) => c.setColor('fill', '#00ff00'), 'fill'],
    ['a new stroke width', (c) => c.setStrokeWidth(2), 'stroke-width']
  ]) {
    test(`${name} reaches the word that had its own, in one undo step`, async ({ page }) => {
      await load(page, STYLED)
      const before = await state(page)
      const size = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
      await page.evaluate(`(${call})(window.svgEditor.svgCanvas)`)
      const after = await state(page)
      expect(after.words).toBe('hello world')
      expect(after.spans.filter((s) => attr in s)).toEqual([])
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())).toBe(size + 1)
      await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
      expect((await state(page)).spans).toEqual(before.spans)
    })
  }

  test('the colour preview shows on the word that had its own', async ({ page }) => {
    await load(page, STYLED)
    const fill = await page.evaluate(() => {
      window.svgEditor.svgCanvas.paintPreview.show('fill', { type: 'solidColor', solidColor: '00ff00', alpha: 100 })
      const painted = getComputedStyle(document.querySelector('#svgcontent text tspan')).fill
      window.svgEditor.svgCanvas.paintPreview.clear('fill')
      return painted
    })
    expect(fill).toBe('rgb(0, 255, 0)')
  })

  test('a superscript stays smaller when the whole text gets a new size', async ({ page }) => {
    await load(page, '<text id="t1" x="100" y="100" font-size="24">x<tspan font-size="70%" baseline-shift="super">2</tspan></text>')
    await page.evaluate(() => window.svgEditor.svgCanvas.setFontSize(48))
    expect((await state(page)).spans[0]['font-size']).toBe('70%')
  })

  test('a colour keeps what else an inline span made elsewhere holds', async ({ page }) => {
    await load(page, '<text id="t1" x="100" y="100" font-size="24">hello <tspan fill="#ff0000" dy="6" opacity="0.5">world</tspan></text>')
    await page.evaluate(() => window.svgEditor.svgCanvas.setColor('fill', '#00ff00'))
    const { spans } = await state(page)
    expect(spans).toHaveLength(1)
    expect(spans[0]).toMatchObject({ dy: '6', opacity: '0.5' })
    expect(spans[0].fill).toBeUndefined()
  })

  for (const [name, call] of [
    ['a font weight', (c) => c.setTextStyle({ 'font-weight': '700' }, 'Font weight')],
    ['small caps', (c) => c.setTextStyle({ 'font-variant-caps': 'small-caps' }, 'Small caps')],
    ['leading', (c) => c.setTextSpacing('leading', 2)],
    ['superscript', (c) => c.setTextScript('super')],
    ['a paragraph style', (c) => c.applyTextStyle({ name: 'Body', kind: 'paragraph', attrs: { 'font-weight': '300' } })]
  ]) {
    test(`${name} leaves a text on a path on its path`, async ({ page }) => {
      await load(page, `${RAIL}<text id="t1" font-size="24"><textPath href="#rail">hello world</textPath></text>`)
      await page.evaluate(`(${call})(window.svgEditor.svgCanvas)`)
      expect(await state(page)).toMatchObject({ onPath: '#rail', words: 'hello world' })
    })
  }

  /** Double-click into the text and select its last five characters. */
  const selectLastWord = async (page) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.textActions.select(document.querySelector('#svgcontent text'), 0, 0)
    })
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('text')
    await page.keyboard.press('End')
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
  }

  test('bold on selected characters of a text on a path keeps the path', async ({ page }) => {
    await load(page, `${RAIL}<text id="t1" font-size="24"><textPath href="#rail">hello world</textPath></text>`)
    await selectLastWord(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setBold(true))
    const after = await state(page)
    expect(after).toMatchObject({ onPath: '#rail', words: 'hello world' })
    expect(after.spans).toMatchObject([{ 'font-weight': 'bold' }])
    // typing on keeps both the path and the bold word
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    expect(await state(page)).toMatchObject({ onPath: '#rail', words: 'hello world!', spans: [{ 'font-weight': 'bold' }] })
  })

  test('a colour picked with characters selected paints those characters only', async ({ page }) => {
    await load(page, '<text id="t1" x="100" y="100" font-size="24" fill="#000000">hello world</text>')
    await selectLastWord(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setColor('fill', '#00ff00'))
    const { html, spans } = await state(page)
    expect(html).toContain('fill="#000000"')
    expect(spans.filter((s) => s.fill === '#00ff00')).toHaveLength(1)
  })
})
