/**
 * A text edit belongs to one text: typing never lands in another object, and the edit ends when the selection moves off it.
 */
import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
<g class="layer"><title>Layer 1</title>
<rect id="box" x="300" y="300" width="80" height="60" fill="#f00"/>
<text id="words" x="100" y="100" font-size="24" fill="#000" xml:space="preserve">hello</text>
</g></svg>`

const state = (page) => page.evaluate(() => {
  const canvas = window.svgEditor.svgCanvas
  const box = document.getElementById('box')
  return {
    mode: canvas.getMode(),
    box: box && box.childNodes.length,
    words: document.getElementById('words')?.textContent ?? null
  }
})

test.describe('text edit session', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await setSvgSource(page, SVG)
    await page.locator('#words').dblclick()
    await expect.poll(async () => (await state(page)).mode).toBe('textedit')
    await page.keyboard.press('End')
  })

  test('a command that moves the selection from the command search ends the edit, and typing reaches no shape', async ({ page }) => {
    await page.locator('#tool_search').click()
    await page.keyboard.type('select inverse')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await state(page)).mode).toBe('select')
    await page.keyboard.type('zz')
    expect(await state(page)).toEqual({ mode: 'select', box: 0, words: 'hello' })
  })

  for (const id of ['select_inverse', 'cycle_next', 'tool_clone', 'delete_selected', 'object_lock_selection']) {
    test(`${id} while typing ends the edit`, async ({ page }) => {
      await page.evaluate((id) => window.svgEditor.commands.run(id), id)
      await expect.poll(async () => (await state(page)).mode).toBe('select')
      await page.keyboard.type('zz')
      expect((await state(page)).box).toBe(0)
      const texts = await page.locator('#svgcontent text').allTextContents()
      expect(texts.every((t) => t === 'hello')).toBe(true)
    })
  }

  test('a text in a group stays in its edit and takes the typing', async ({ page }) => {
    await page.keyboard.press('Escape')
    await page.evaluate(() => {
      window.svgEditor.commands.run('select_all')
      window.svgEditor.commands.run('tool_group_elements')
      window.svgEditor.svgCanvas.clearSelection()
    })
    await page.locator('#words').dblclick() // enters the group
    await page.locator('#words').dblclick()
    await expect.poll(async () => (await state(page)).mode).toBe('textedit')
    await page.keyboard.press('End')
    await page.keyboard.type('zz')
    expect(await state(page)).toEqual({ mode: 'textedit', box: 0, words: 'hellozz' })
    // a command that moves the selection inside the group ends the edit and leaves the new selection
    await page.evaluate(() => window.svgEditor.commands.run('cycle_next'))
    await expect.poll(async () => (await state(page)).mode).toBe('select')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().map((e) => e.id))).toEqual(['box'])
  })

  test('a text setting changed with only a shape selected leaves the keyboard with the shortcuts', async ({ page }) => {
    await page.keyboard.press('Escape')
    await page.evaluate(() => {
      const canvas = window.svgEditor.svgCanvas
      canvas.selectOnly([document.getElementById('box')])
      canvas.setFontFamily('serif')
    })
    expect(await page.evaluate(() => document.activeElement?.id)).not.toBe('text')
  })

  test('an emptied text goes when the selection moves on, and the newly selected shape stays', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.evaluate(() => window.svgEditor.commands.run('select_inverse'))
    await expect.poll(async () => (await state(page)).mode).toBe('select')
    expect(await state(page)).toEqual({ mode: 'select', box: 0, words: null })
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().map((e) => e.id))).toEqual(['box'])
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect((await state(page)).words).toBe('hello')
  })
})
