import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// A dialog that is open has the keyboard: no shortcut edits the drawing behind it, and a preview it has not
// confirmed is not part of what gets saved. A held key (Space-pan) is let go however its release is missed.
test.describe('dialogs and held keys', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.setConfig({ gridSnapping: false })
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <rect id="a" x="100" y="100" width="100" height="50" fill="#ff0000"/>
        <rect id="b" x="300" y="200" width="60" height="60" fill="#0000ff"/>
      </g>
    </svg>`)
  })

  const select = (page, id) => page.evaluate((i) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(i)], true), id)
  const run = (page, id) => page.evaluate((c) => window.svgEditor.commands.run(c), id)
  const saved = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
  const undoSize = (page) => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
  const mode = (page) => page.evaluate(() => window.svgEditor.svgCanvas.getMode())
  const inParams = (page, js) => page.evaluate(`document.querySelector('se-params-dialog').shadowRoot.${js}`)
  const scaleTo = (page, value) => inParams(page, `querySelector('#pd_scaleH').value = ${value}, document.querySelector('se-params-dialog').shadowRoot.querySelector('#pd_scaleH').dispatchEvent(new Event('input', { bubbles: true }))`)
  /** Focus where a click on a dialog's title or an empty area leaves it: off every field. */
  const dropFocus = (page) => page.evaluate(() => {
    let el = document.activeElement
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
    el?.blur()
  })

  test('Delete, Undo and Save leave the drawing alone while a modal dialog is open', async ({ page }) => {
    await select(page, 'b')
    await page.keyboard.press('ArrowRight') // one step for Undo to take back
    await select(page, 'a')
    const steps = await undoSize(page)
    await run(page, 'tool_transform_each')
    await dropFocus(page)
    await page.keyboard.press('Delete')
    await page.keyboard.press('ControlOrMeta+z')
    await expect(page.locator('#a')).toHaveCount(1)
    expect(await undoSize(page)).toBe(steps)
    await inParams(page, 'querySelector("#pd_cancel").click()')
  })

  test('a modal overlay that is not a <dialog> holds the keyboard too', async ({ page }) => {
    await select(page, 'a')
    await page.evaluate(() => {
      const button = document.querySelector('#stroke_color')
      const box = button.getBoundingClientRect
      button.getBoundingClientRect = () => ({ width: 0, height: 0 }) // no swatch to anchor to: the centred modal
      button.openColorDialog()
      button.getBoundingClientRect = box
    })
    await dropFocus(page)
    await page.keyboard.press('Delete')
    await expect(page.locator('#a')).toHaveCount(1)
  })

  test('the colour popover beside its swatch is not modal: shortcuts still work', async ({ page }) => {
    await select(page, 'a')
    await page.evaluate(() => document.querySelector('#stroke_color').openColorDialog())
    await page.waitForSelector('se-color-dialog.popover', { state: 'attached' })
    await dropFocus(page)
    await page.keyboard.press('Delete')
    await expect(page.locator('#a')).toHaveCount(0)
  })

  test('shortcuts work again once the dialog is closed', async ({ page }) => {
    await select(page, 'a')
    await run(page, 'tool_transform_each')
    await inParams(page, 'querySelector("#pd_cancel").click()')
    await page.keyboard.press('Delete')
    await expect(page.locator('#a')).toHaveCount(0)
  })

  test('an unconfirmed preview is not saved; OK saves it and tells the host', async ({ page }) => {
    await select(page, 'a')
    const before = await saved(page)
    await page.evaluate(() => {
      window.changes = 0
      window.svgEditor.svgCanvas.bind('documentChanged', () => window.changes++)
    })
    await run(page, 'tool_transform_each')
    await scaleTo(page, 300)
    expect(await saved(page)).toBe(before)
    // the preview is still on screen
    expect(await page.evaluate(() => document.querySelector('#a').getBoundingClientRect().width)).toBeGreaterThan(250)
    await page.evaluate(() => { window.changes = 0 })
    await inParams(page, 'querySelector("#pd_ok").click()')
    expect(await saved(page)).not.toBe(before)
    await expect.poll(() => page.evaluate(() => window.changes)).toBeGreaterThan(0)
  })

  test('an unconfirmed preview is not exported either (a host writes a PNG on every save)', async ({ page }) => {
    await select(page, 'a')
    // every element of the exported SVG with its attributes (their order says nothing)
    const exported = () => page.evaluate(async () => {
      const { svg } = await window.svgEditor.svgCanvas.rasterExport('PNG', 1, 'x', { avoidEvent: true })
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
      return Array.from(doc.querySelectorAll('*'), (el) => [el.tagName, ...Array.from(el.attributes, (a) => `${a.name}=${a.value}`).sort()].join(' '))
    })
    const before = await exported()
    await select(page, 'a') // an export clears the selection
    await run(page, 'tool_transform_each')
    await scaleTo(page, 300)
    expect(await exported()).toEqual(before)
    await inParams(page, 'querySelector("#pd_cancel").click()')
  })

  test('a Split Into Grid preview saves the shape it has not split yet', async ({ page }) => {
    await select(page, 'a')
    const before = await saved(page)
    await run(page, 'tool_split_grid')
    await inParams(page, 'querySelector("#pd_rows").dispatchEvent(new Event("input", { bubbles: true }))')
    await expect(page.locator('#a')).toHaveCount(0)
    expect(await saved(page)).toBe(before)
    await inParams(page, 'querySelector("#pd_cancel").click()')
    expect(await saved(page)).toBe(before)
  })

  for (const [name, miss] of [
    ['released in a panel field', async (page) => {
      await page.evaluate(() => {
        const input = document.body.appendChild(document.createElement('input'))
        document.querySelector('[data-svgedit-root]').append(input)
        input.id = 'somefield'
        input.focus()
      })
      await page.keyboard.up('Space')
      await page.evaluate(() => document.querySelector('#somefield').remove())
    }],
    ['never released, the window losing focus', async (page) => {
      await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    }]
  ]) {
    test(`Space-pan ends when the key is ${name}`, async ({ page }) => {
      await page.evaluate(() => document.querySelector('[data-svgedit-root]').focus())
      await page.keyboard.down('Space')
      await miss(page)
      expect(await page.evaluate(() => window.svgEditor.svgCanvas.gesture.spaceKey)).toBe(false)
    })
  }

  test('a tap on Space keeps the tool', async ({ page }) => {
    await run(page, 'tool_rect')
    await page.evaluate(() => document.querySelector('[data-svgedit-root]').focus())
    await page.keyboard.press('Space')
    expect(await mode(page)).toBe('rect')
  })
})
