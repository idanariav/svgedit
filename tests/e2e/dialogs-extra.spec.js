import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

test.describe('Dialog helpers', () => {
  test('seAlert creates alert dialog', async ({ page }) => {
    await page.goto('/index.html')
    await page.waitForFunction(() => typeof window.seAlert === 'function')

    const created = await page.evaluate(() => {
      const before = document.querySelectorAll('se-plain-alert-dialog').length
      window.seAlert('Cover alert dialog')
      const after = document.querySelectorAll('se-plain-alert-dialog').length
      return after > before
    })

    expect(created).toBe(true)
  })
})

// Only an answer the user gave runs what a question guards (New and Open throw the drawing and its undo history away)
test.describe('Confirm dialog answers', () => {
  const askNew = async (page) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.svgCanvas.addSVGElementsFromJson({ element: 'rect', attr: { id: 'keep', x: 10, y: 10, width: 50, height: 50 } })
      window.svgEditor.commands.run('tool_clear')
    })
    await expect(page.locator('se-plain-alert-dialog dialog')).toBeVisible()
  }
  const dialogs = (page) => page.locator('se-plain-alert-dialog')
  const drawingKept = (page) => page.evaluate(() => Boolean(document.querySelector('#svgcontent #keep')))

  test('a dialog the browser closes without an answer clears nothing', async ({ page }) => {
    await askNew(page)
    // what Android's back button does: the dialog closes and no key was pressed
    await page.locator('se-plain-alert-dialog dialog').evaluate((d) => d.close())
    await expect(dialogs(page)).toHaveCount(0)
    expect(await drawingKept(page)).toBe(true)
  })

  test('a shortcut or a held key is not an answer', async ({ page }) => {
    await askNew(page)
    await page.keyboard.press('Control+o')
    await page.keyboard.press('Meta+o')
    await page.keyboard.press('Alt+o')
    // a key already down when the dialog opened only auto-repeats in it
    for (const key of ['o', 'Enter']) {
      await page.locator('se-plain-alert-dialog button').first().dispatchEvent('keydown', { key, repeat: true, bubbles: true })
    }
    await expect(dialogs(page)).toHaveCount(1)
    expect(await drawingKept(page)).toBe(true)
    await page.keyboard.down('Shift')
    await page.keyboard.press('O')
    await page.keyboard.up('Shift')
    await expect(dialogs(page)).toHaveCount(0)
    expect(await drawingKept(page)).toBe(false)
  })

  test('a held Enter does not press the focused button', async ({ page }) => {
    await askNew(page)
    // Playwright marks a second keydown of a key that is still down as a repeat
    await page.locator('se-plain-alert-dialog button').first().evaluate((b) => b.blur())
    await page.keyboard.down('Enter')
    await page.locator('se-plain-alert-dialog button').first().focus()
    await page.keyboard.down('Enter')
    await page.keyboard.up('Enter')
    await expect(dialogs(page)).toHaveCount(1)
    expect(await drawingKept(page)).toBe(true)
  })

  test('the letter that answers is not typed into the field that gets the focus back', async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      const field = document.createElement('input')
      field.id = 'behind'
      field.value = 'abc'
      window.svgEditor.$container.append(field)
      field.focus()
      window.seConfirm('Question?').then((answer) => { window.answer = answer })
    })
    await expect(page.locator('se-plain-alert-dialog dialog')).toBeVisible()
    await page.keyboard.press('c')
    await expect.poll(() => page.evaluate(() => window.answer)).toBe('Cancel')
    await expect(page.locator('#behind')).toHaveValue('abc')
  })
})
