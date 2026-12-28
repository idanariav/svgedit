// The name prompts (sePrompt): the keys that answer the dialog are the dialog's, the text field keeps its selection,
// the prompt opens in the editor that asked, and a name never overwrites a saved preset.
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, setSvgSource, answerTextPrompt } from './helpers.js'
import { mountHost, openLeaf } from './host-harness.js'

test.describe('name prompt', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
      <text id="a" x="20" y="60" font-size="30" fill="#aa0000">Head</text></g></svg>`)
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('a')], true))
  })

  const input = (page) => page.locator('se-text-prompt-dialog #text_prompt_input')
  const open = (page) => page.evaluate(() => { window.svgEditor.commands.run('tool_para_style_new') })
  const selected = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((e) => e.id))

  for (const key of ['Escape', 'Enter']) {
    test(`${key} answers the prompt and does nothing to the drawing behind it`, async ({ page }) => {
      await open(page)
      await expect(input(page)).toBeFocused()
      await page.evaluate(() => {
        window.ran = []
        const run = window.svgEditor.commands.tryRun.bind(window.svgEditor.commands)
        window.svgEditor.commands.tryRun = (id, ...rest) => { window.ran.push(id); return run(id, ...rest) }
      })
      await page.keyboard.press(key)
      await expect(input(page)).toBeHidden()
      expect(await page.evaluate(() => window.ran)).toEqual([])
      expect(await selected(page)).toEqual(['a'])
    })
  }
})

test.describe('name prompt callers', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
      <text id="a" x="20" y="60" font-size="30" fill="#aa0000">Head</text>
      <rect id="r" x="100" y="100" width="50" height="50"/></g></svg>`)
  })
  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const run = (page, id) => page.evaluate((c) => { window.svgEditor.commands.run(c) }, id)
  const library = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem('svg-edit-class-library') ?? '[]'))

  test('a new character style from selected characters styles them', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById('a')], true)
      c.textActions.start(document.getElementById('a'))
      const ta = window.svgEditor.$id('text')
      ta.focus()
      ta.setSelectionRange(1, 4)
      ta.dispatchEvent(new Event('select'))
    })
    await run(page, 'tool_char_style_new')
    await answerTextPrompt(page, 'Emph')
    await expect.poll(() => page.evaluate(() => {
      const r = document.querySelector('#a tspan[data-text-style]')
      return r && r.textContent
    })).toBe('ead')
  })

  test('a new style never replaces a saved preset of the same name', async ({ page }) => {
    const saved = [{ name: 'Head', scope: 'shape', attrs: { fill: '#00ff00' } }]
    await page.evaluate((s) => window.localStorage.setItem('svg-edit-class-library', JSON.stringify(s)), saved)
    await select(page, 'a')
    await run(page, 'tool_para_style_new')
    await answerTextPrompt(page, 'Head')
    await expect(page.locator('se-plain-alert-dialog')).toBeAttached()
    expect(await library(page)).toEqual(saved)
    expect(await page.evaluate(() => document.getElementById('a').hasAttribute('data-para-style'))).toBe(false)
  })

  test('Make link asks in the editor, not with the browser prompt (Electron has none)', async ({ page }) => {
    await page.evaluate(() => { window.prompt = () => { throw new Error('prompt() is not supported') } })
    await select(page, 'r')
    await run(page, 'tool_make_link')
    await answerTextPrompt(page, 'https://example.com/')
    await expect.poll(() => page.evaluate(() => document.getElementById('r').parentElement.getAttribute('href') ??
      document.getElementById('r').parentElement.getAttribute('xlink:href'))).toBe('https://example.com/')
  })
})

test.describe('name prompt in a host with two drawings', () => {
  test('a new text style asks in the drawing that ran the command', async ({ page }) => {
    await mountHost(page)
    await openLeaf(page, 'b', `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>
      <text id="b_t" x="20" y="60" font-size="30">Head</text></g></svg>`)
    await page.evaluate(() => {
      const c = window.host.canvas('b')
      c.selectOnly([c.getElement('b_t')], true)
      window.host.leaves.get('b').editor.commands.run('tool_para_style_new')
    })
    await expect.poll(() => page.evaluate(() => [...window.host.leaves].filter(([, leaf]) =>
      leaf.container.querySelector('se-text-prompt-dialog').$dialog.open).map(([id]) => id))).toEqual(['b'])
    await page.keyboard.press('Escape')
  })
})
