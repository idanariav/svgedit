import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The fill/stroke colour picker is a popover anchored to its swatch: no backdrop, a
// click outside applies, Escape cancels, an untouched click-away changes nothing.

const setup = async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await visitAndApproveStorage(page)
  await page.evaluate(() => {
    window.svgEditor.configObj.pref('uiMode', 'desktop', true)
    document.querySelector('.svg_editor').classList.remove('ui-tablet')
    const c = window.svgEditor.svgCanvas
    const el = c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { x: 100, y: 100, width: 100, height: 80, fill: '#ff0000', id: 'r1' } })
    c.selectOnly([el], true)
  })
  await page.waitForTimeout(300)
}
const fill = (page) => page.evaluate(() => document.querySelector('#r1').getAttribute('fill'))
const open = async (page) => {
  await page.locator('#fill_color').click()
  await page.waitForSelector('se-color-dialog.popover', { state: 'attached' })
}
const pick = (page, hex) => page.evaluate((h) => document.querySelector('se-color-dialog')._currentPanel.setFromHex(h), hex)
const isOpen = (page) => page.evaluate(() => !!document.querySelector('se-color-dialog'))
// what is on screen: a preview is painted over the drawing, never written to it
const seen = (page) => page.evaluate(() => getComputedStyle(document.querySelector('#r1')).fill)
const run = (page, id) => page.evaluate((id) => window.svgEditor.commands.run(id), id)

test.describe('colour popover', () => {
  test('opens beside its swatch without a backdrop, previews live, applies on outside click', async ({ page }) => {
    await setup(page)
    await open(page)
    const geo = await page.evaluate(() => {
      const d = document.querySelector('se-color-dialog')
      const m = d.shadowRoot.querySelector('.cp-modal').getBoundingClientRect()
      const a = document.querySelector('#fill_color').getBoundingClientRect()
      const backdrop = getComputedStyle(d.shadowRoot.querySelector('.cp-backdrop')).display
      return { backdrop, near: Math.abs(m.left - a.left) < 200, notCovering: m.bottom <= a.top || m.top >= a.bottom, inView: m.top >= 0 && m.bottom <= innerHeight }
    })
    expect(geo).toEqual({ backdrop: 'none', near: true, notCovering: true, inView: true })

    await pick(page, '00ff00')
    expect(await seen(page)).toBe('rgb(0, 255, 0)') // live preview
    expect(await fill(page)).toBe('#ff0000') // and the drawing is untouched
    await page.mouse.click(900, 700) // empty canvas area
    await expect.poll(() => isOpen(page)).toBe(false)
    expect(await fill(page)).toBe('#00ff00')

    await page.evaluate(() => document.querySelector('#tool_undo').click())
    await expect.poll(() => fill(page)).toBe('#ff0000') // undo records old -> new
  })

  test('Escape reverts the preview; an untouched click-away changes nothing', async ({ page }) => {
    await setup(page)
    await open(page)
    await pick(page, '0000ff')
    expect(await seen(page)).toBe('rgb(0, 0, 255)')
    await page.keyboard.press('Escape')
    await expect.poll(() => isOpen(page)).toBe(false)
    expect(await fill(page)).toBe('#ff0000')

    await open(page)
    await page.mouse.click(900, 700)
    await expect.poll(() => isOpen(page)).toBe(false)
    expect(await fill(page)).toBe('#ff0000')
  })

  test('clicking the swatch again closes (commits) the popover instead of reopening it', async ({ page }) => {
    await setup(page)
    await open(page)
    await pick(page, '112233')
    await page.locator('#fill_color').click()
    await expect.poll(() => isOpen(page)).toBe(false)
    expect(await fill(page)).toBe('#112233')
  })

  test('a single click in the colour field is a change: previewed, and applied on click-away', async ({ page }) => {
    await setup(page)
    await open(page)
    const box = await page.evaluate(() => {
      const r = document.querySelector('se-color-dialog').shadowRoot.querySelector('.cp-hsv').getBoundingClientRect()
      return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.8 }
    })
    await page.mouse.click(box.x, box.y) // click, no drag
    const previewed = await seen(page)
    expect(previewed).not.toBe('rgb(255, 0, 0)')
    await page.mouse.click(900, 700)
    await expect.poll(() => isOpen(page)).toBe(false)
    expect(await seen(page)).toBe(previewed)
    expect(await fill(page)).not.toBe('#ff0000')
  })

  test('the footer shows Apply and Cancel; Enter from a focused field applies', async ({ page }) => {
    await setup(page)
    await open(page)
    const footVisible = await page.evaluate(() => getComputedStyle(document.querySelector('se-color-dialog').shadowRoot.querySelector('.cp-foot')).display !== 'none')
    expect(footVisible).toBe(true)
    await pick(page, '445566')
    await page.evaluate(() => document.querySelector('se-color-dialog').shadowRoot.querySelector('[data-field="hex"] input').focus())
    await page.keyboard.press('Enter')
    await expect.poll(() => isOpen(page)).toBe(false)
    expect(await fill(page)).toBe('#445566')

    await open(page)
    await pick(page, '778899')
    await page.evaluate(() => document.querySelector('se-color-dialog').shadowRoot.querySelector('.cp-btn-ghost').click())
    await expect.poll(() => isOpen(page)).toBe(false)
    expect(await fill(page)).toBe('#445566') // Cancel reverts
  })

  test('an opacity-only change is one undo step, and undo puts the opacity back', async ({ page }) => {
    await setup(page)
    const state = () => page.evaluate(() => ({
      fill: document.querySelector('#r1').getAttribute('fill'),
      opacity: document.querySelector('#r1').getAttribute('fill-opacity'),
      undo: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize()
    }))
    const before = await state()
    await open(page)
    // The dialog's own apply event: same colour, half opacity.
    await page.evaluate(() => document.querySelector('se-color-dialog').dispatchEvent(new CustomEvent('change', {
      detail: { paint: { type: 'solidColor', solidColor: 'ff0000', alpha: 50 } }
    })))
    expect(await state()).toEqual({ fill: '#ff0000', opacity: '0.5', undo: before.undo + 1 })

    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await state()).toEqual(before)
  })

  test('a colour and opacity change together are one undo step', async ({ page }) => {
    await setup(page)
    const undo = () => page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    const start = await undo()
    await page.evaluate(() => window.svgEditor.svgCanvas.setPaint('fill', { solidColor: '00ff00', alpha: 40 }))
    expect(await undo()).toBe(start + 1)
    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    expect(await fill(page)).toBe('#ff0000')
    expect(await page.evaluate(() => document.querySelector('#r1').getAttribute('fill-opacity'))).not.toBe('0.4')
  })

  test('the touch shell keeps the centred modal', async ({ page }) => {
    await setup(page)
    await page.evaluate(() => { document.querySelector('.svg_editor').classList.add('ui-tablet') })
    await page.evaluate(() => document.querySelector('#fill_color').openColorDialog())
    expect(await page.evaluate(() => document.querySelector('se-color-dialog').classList.contains('popover'))).toBe(false)
  })

  test('deleting the shape during a preview keeps its colour for undo', async ({ page }) => {
    await setup(page)
    await open(page)
    await pick(page, '00ff00')
    await page.keyboard.press('Delete')
    await page.mouse.click(900, 700)
    await expect.poll(() => isOpen(page)).toBe(false)
    await run(page, 'tool_undo')
    expect(await fill(page)).toBe('#ff0000')
  })

  test('a move made during a cancelled preview does not carry the preview into history', async ({ page }) => {
    await setup(page)
    await open(page)
    await pick(page, '00ff00')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Escape')
    await run(page, 'tool_undo')
    expect(await fill(page)).toBe('#ff0000')
    await run(page, 'tool_redo')
    expect(await fill(page)).toBe('#ff0000')
  })

  test('undo during a preview stays undone after the colour is applied', async ({ page }) => {
    await setup(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setPaint('fill', { solidColor: '0000ff' }))
    await open(page)
    await pick(page, '00ff00')
    await page.keyboard.press('ControlOrMeta+z')
    await page.mouse.click(900, 700)
    await expect.poll(() => isOpen(page)).toBe(false)
    expect(await fill(page)).toBe('#00ff00')
    await run(page, 'tool_undo')
    expect(await fill(page)).toBe('#ff0000') // not the blue the user had undone
  })

  test('a save during a preview holds the drawing, not the preview', async ({ page }) => {
    await setup(page)
    await open(page)
    await pick(page, '00ff00')
    const saved = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    expect(saved).toContain('fill="#ff0000"')
    expect(saved).not.toContain('#00ff00')
    await page.keyboard.press('Escape')
  })

  test('opening the other swatch without a pointer applies the first as one undo step', async ({ page }) => {
    await setup(page)
    await open(page)
    await pick(page, '00ff00')
    await page.evaluate(() => document.querySelector('#stroke_color').openColorDialog()) // command search, a hotkey
    await page.keyboard.press('Escape')
    expect(await fill(page)).toBe('#00ff00')
    await run(page, 'tool_undo')
    expect(await fill(page)).toBe('#ff0000')
  })

  test('a gradient and a pattern preview on screen and leave nothing behind', async ({ page }) => {
    await setup(page)
    await open(page)
    await pick(page, '00ff00')
    const preview = (tab) => page.evaluate((tab) => {
      const d = document.querySelector('se-color-dialog')
      d._switchTab(tab)
      d._currentPanel.dispatchEvent(new CustomEvent('color-change', { bubbles: true }))
    }, tab)
    await preview('linear')
    expect(await seen(page)).toContain('se_preview_fill')
    await preview('pattern')
    const onScreen = await page.evaluate(() => {
      const id = getComputedStyle(document.querySelector('#r1')).fill.match(/#([^")]+)/)[1]
      return document.getElementById(id).tagName
    })
    expect(onScreen).toBe('pattern')
    await page.keyboard.press('Escape')
    expect(await seen(page)).toBe('rgb(255, 0, 0)')
    expect(await fill(page)).toBe('#ff0000')
    expect(await page.evaluate(() => document.querySelectorAll('[id^="se_preview"]').length)).toBe(0)
  })

  test('the swatch shows the colour an imported shape actually has, and a group its opacity', async ({ page }) => {
    await setup(page)
    const swatch = (attrs, group) => page.evaluate(({ attrs, group }) => {
      const c = window.svgEditor.svgCanvas
      const make = () => c.addSVGElementsFromJson({ element: 'rect', attr: { x: 0, y: 0, width: 10, height: 10, id: c.getNextId() } })
      const els = group ? [make(), make()] : [make()]
      for (const el of els) {
        el.removeAttribute('fill')
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
      }
      let target = els[0]
      if (group) {
        target = c.addSVGElementsFromJson({ element: 'g', attr: { id: c.getNextId() } })
        target.append(...els)
      }
      c.clearSelection()
      c.selectOnly([target], true)
      window.svgEditor.bottomPanel.updateColorpickers()
      const { paint } = document.querySelector('#fill_color').paintBox
      return [paint.solidColor, paint.alpha]
    }, { attrs, group })
    expect(await swatch({})).toEqual(['000000', 100])
    expect(await swatch({ fill: 'red' })).toEqual(['ff0000', 100])
    expect(await swatch({ fill: 'rgb(0, 128, 0)' })).toEqual(['008000', 100])
    expect(await swatch({ fill: '#f00' })).toEqual(['ff0000', 100])
    expect(await swatch({ fill: '#0000ff', 'fill-opacity': '0.3' }, true)).toEqual(['0000ff', 30])
  })

  // the preview is CSS and the commit writes attributes: they must reach the same shapes
  for (const type of ['fill', 'stroke']) {
    test(`a ${type} preview reaches exactly what OK paints, in nested groups and paint layers`, async ({ page }) => {
      await setup(page)
      await page.evaluate(() => {
        const c = window.svgEditor.svgCanvas
        const add = (element, id, attr = {}) => c.addSVGElementsFromJson({ element, attr: { id, fill: '#ff0000', stroke: '#000000', 'stroke-width': 4, x: 10, y: 10, width: 50, height: 50, ...attr } })
        const layered = add('rect', 'layered')
        c.undoMgr.snapshots.baseline()
        c.selectOnly([layered], true)
        window.svgEditor.commands.run('appearance_add_stroke', { paint: '#ffffff', width: 20 })
        window.svgEditor.commands.run('appearance_stroke_align', { align: 'inside' })
        const wrapper = c.getSelectedElements()[0]
        const inner = add('g', 'inner')
        inner.append(add('line', 'ln', { x1: 0, y1: 0, x2: 9, y2: 9 }), add('ellipse', 'el', { cx: 5, cy: 5, rx: 4, ry: 4 }))
        const outer = add('g', 'outer')
        outer.append(inner, wrapper)
        c.clearSelection()
        c.selectOnly([outer, document.getElementById('r1')], true)
      })
      const painted = () => page.evaluate((type) => Array.from(document.querySelectorAll('#svgcontent rect, #svgcontent line, #svgcontent ellipse, #svgcontent path'))
        .map((e) => getComputedStyle(e)[type] === 'rgb(0, 255, 0)'), type)
      await page.evaluate((type) => document.getElementById(`${type}_color`).openColorDialog(), type)
      await pick(page, '00ff00')
      const previewed = await painted()
      expect(previewed.filter(Boolean).length).toBeGreaterThan(2)
      await page.evaluate(() => document.querySelector('se-color-dialog')._onApply())
      expect(await painted()).toEqual(previewed)
    })
  }
})

// A key pressed on a control of a popover is that control's, not a shortcut on the drawing behind it (domScope.ts ownsKeyEvent).
test.describe('colour popover keyboard', () => {
  const shape = (page) => page.evaluate(() => {
    const el = document.querySelector('#r1')
    return el && `${el.getAttribute('x')},${el.getAttribute('y')}`
  })
  const value = (page, field) => page.locator(`se-color-dialog [data-field="${field}"] input`).inputValue()
  const strip = (page, cls) => page.locator(`se-color-dialog .${cls}`)

  test('a click on the square or a strip gives it the arrow keys, and the shape stays put', async ({ page }) => {
    await setup(page)
    await open(page)
    await strip(page, 'cp-hsv').click({ position: { x: 60, y: 60 } })
    const s = Number(await value(page, 's'))
    await page.keyboard.press('ArrowRight')
    expect(Number(await value(page, 's'))).toBe(s + 1)
    await page.keyboard.press('PageUp')
    await strip(page, 'cp-hue').click()
    const h = Number(await value(page, 'h'))
    await page.keyboard.press('ArrowDown')
    expect(Number(await value(page, 'h'))).toBe(h + 1)
    await page.keyboard.press('PageUp')
    expect(Number(await value(page, 'h'))).toBe(h + 1 - 36)
    await strip(page, 'cp-alpha').click()
    const a = Number(await value(page, 'a'))
    await page.keyboard.press('ArrowLeft')
    expect(Number(await value(page, 'a'))).toBe(a - 1)
    await page.keyboard.press('PageDown')
    expect(Number(await value(page, 'a'))).toBe(a - 11)
    expect(await shape(page)).toBe('100,100')
  })

  test('Delete, Backspace and arrows on a focused button leave the drawing alone; Space presses it', async ({ page }) => {
    await setup(page)
    await open(page)
    await page.locator('se-color-dialog .cp-btn-ghost').focus()
    for (const key of ['Delete', 'Backspace', 'ArrowRight', 'ArrowDown']) await page.keyboard.press(key)
    expect(await shape(page)).toBe('100,100')
    await page.keyboard.press('Space')
    await expect.poll(() => isOpen(page)).toBe(false)
  })

  test('undo still works from a focused control of the popover', async ({ page }) => {
    await setup(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setPaint('fill', { solidColor: '0000ff' }))
    await open(page)
    await page.locator('se-color-dialog .cp-btn-ghost').focus()
    await page.keyboard.press('ControlOrMeta+z')
    expect(await fill(page)).toBe('#ff0000')
  })

  test('Delete on a button of another popover leaves the shape', async ({ page }) => {
    await setup(page)
    await page.evaluate(() => {
      const root = document.querySelector('se-class-select').shadowRoot
      root.querySelector('[role="dialog"]').style.display = ''
      root.querySelector('[role="dialog"] button').focus()
    })
    await page.keyboard.press('Delete')
    await page.keyboard.press('ArrowRight')
    expect(await shape(page)).toBe('100,100')
  })

  test('the "Current" swatch shows the paint as it is: its opacity, and nothing for no paint', async ({ page }) => {
    const current = () => page.evaluate(() =>
      document.querySelector('se-color-dialog').shadowRoot.querySelector('[data-role="current-fill"]').style.background)
    await setup(page)
    await page.evaluate(() => window.svgEditor.svgCanvas.setPaint('fill', { solidColor: 'ff0000', alpha: 50 }))
    await open(page)
    expect(await current()).toBe('rgba(255, 0, 0, 0.5)')
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.svgEditor.svgCanvas.setColor('fill', 'none'))
    await page.evaluate(() => document.querySelector('#fill_color').setPaint({ type: 'none', alpha: 100 }))
    await open(page)
    expect(await current()).toBe('none')
  })
})
