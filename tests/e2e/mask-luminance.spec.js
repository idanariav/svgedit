import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// A mask is a silhouette (`mask-type="alpha"`) that keeps its paint, so Luminance can read it by brightness; Invert flips it
// through a filter on one wrapper group; the mask view and the switch-off are display only. Each must survive a save and
// reload and an undo / redo, and leave checkDrawing clean.

/** In the page: a red rect masked by a gradient rect below it (white on the left, black on the right). */
const setup = () => {
  const c = window.svgEditor.svgCanvas
  const defs = c.findDefs()
  const grad = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient')
  grad.id = 'mlgrad'
  grad.innerHTML = '<stop offset="0.5" stop-color="#fff"/><stop offset="0.5" stop-color="#000"/>'
  defs.append(grad)
  const bottom = c.addSVGElementsFromJson({ element: 'rect', attr: { x: 100, y: 100, width: 200, height: 100, id: c.getNextId(), fill: 'url(#mlgrad)', stroke: '#00f', 'stroke-width': 4, opacity: 0.5 } })
  const top = c.addSVGElementsFromJson({ element: 'rect', attr: { x: 100, y: 100, width: 200, height: 100, id: c.getNextId(), fill: '#f00', stroke: 'none' } })
  c.selectOnly([bottom, top])
  c.clipMask.setMask()
  return top.id
}

/** In the page: the alpha of the masked rect, rendered alone, at document points (left half, right half). */
const coverage = async (id) => {
  const c = window.svgEditor.svgCanvas
  const doc = new DOMParser().parseFromString(c.getSvgString(), 'image/svg+xml')
  // only the masked rect: drop every other shape of the layers
  for (const el of [...doc.querySelectorAll('g.layer > *')]) if (el.id !== id && el.tagName !== 'title') el.remove()
  const svg = new XMLSerializer().serializeToString(doc)
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  const at = (x, y) => ctx.getImageData(x, y, 1, 1).data[3]
  return [at(150, 150), at(250, 150)]
}

test.describe('Mask luminance, invert, view and switch-off', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('a new mask is an alpha silhouette that keeps its fill; Luminance reads its brightness and survives a reload', async ({ page }) => {
    const id = await page.evaluate(setup)
    const out = await page.evaluate(async ({ id, coverageSrc }) => {
      const coverage = eval(coverageSrc) // eslint-disable-line no-eval
      const c = window.svgEditor.svgCanvas
      const el = document.getElementById(id)
      const mask = c.clipMask.maskOf(el)
      const clone = mask.firstElementChild
      const made = {
        type: mask.getAttribute('mask-type'),
        fill: clone.getAttribute('fill'),
        stroke: clone.getAttribute('stroke'),
        opacity: clone.getAttribute('opacity'),
        luminance: c.clipMask.isLuminance(el),
        alpha: await coverage(id)
      }
      c.selectOnly([el])
      c.clipMask.setLuminance(true)
      const lum = { type: mask.getAttribute('mask-type'), luminance: c.clipMask.isLuminance(el), alpha: await coverage(id) }
      c.undoMgr.undo()
      const undone = c.clipMask.maskOf(document.getElementById(id)).getAttribute('mask-type')
      c.undoMgr.redo()
      c.setSvgString(c.getSvgString())
      const reloaded = c.clipMask.isLuminance(document.getElementById(id))
      return { made, lum, undone, reloaded, findings: c.checkDrawing().map((f) => f.code) }
    }, { id, coverageSrc: `(${coverage})` })
    expect(out.made).toEqual({ type: 'alpha', fill: 'url(#mlgrad)', stroke: 'none', opacity: null, luminance: false, alpha: [255, 255] })
    expect(out.lum.type).toBeNull()
    expect(out.lum.luminance).toBe(true)
    expect(out.lum.alpha[0]).toBeGreaterThan(240) // white half shows
    expect(out.lum.alpha[1]).toBeLessThan(15) // black half hides
    expect(out.undone).toBe('alpha')
    expect(out.reloaded).toBe(true)
    expect(out.findings).toEqual([])
  })

  test('Invert flips the mask in both modes, keeps a feather, survives a reload and goes with Release', async ({ page }) => {
    const id = await page.evaluate(setup)
    const out = await page.evaluate(async ({ id, coverageSrc }) => {
      const coverage = eval(coverageSrc) // eslint-disable-line no-eval
      const c = window.svgEditor.svgCanvas
      const el = () => document.getElementById(id)
      c.selectOnly([el()])
      c.clipMask.setLuminance(true)
      c.clipMask.setInverted(true)
      const lumInv = await coverage(id)
      c.clipMask.setLuminance(false)
      const alphaInv = await coverage(id) // the silhouette covers the whole box: inverted, nothing shows inside it
      c.clipMask.setLuminance(true)
      c.clipMask.setFeather(4)
      c.setSvgString(c.getSvgString())
      c.selectOnly([el()])
      const reloaded = { inverted: c.clipMask.isInverted(el()), luminance: c.clipMask.isLuminance(el()), alpha: await coverage(id) }
      const findings = c.checkDrawing().map((f) => f.code)
      const filterId = c.clipMask.maskOf(el()).firstElementChild.getAttribute('filter').replace(/^url\(#|\)$/g, '')
      c.clipMask.setInverted(false)
      const uninverted = { inverted: c.clipMask.isInverted(el()), filterGone: !document.getElementById(filterId), alpha: await coverage(id) }
      c.clipMask.setInverted(true)
      const filterId2 = c.clipMask.maskOf(el()).firstElementChild.getAttribute('filter').replace(/^url\(#|\)$/g, '')
      c.clipMask.releaseClipMask()
      const released = { mask: el().hasAttribute('mask'), filterGone: !document.getElementById(filterId2) }
      return { lumInv, alphaInv, reloaded, findings, uninverted, released }
    }, { id, coverageSrc: `(${coverage})` })
    expect(out.lumInv[0]).toBeLessThan(15)
    expect(out.lumInv[1]).toBeGreaterThan(240)
    expect(out.alphaInv).toEqual([0, 0])
    expect(out.reloaded.inverted).toBe(true)
    expect(out.reloaded.luminance).toBe(true)
    expect(out.reloaded.alpha[0]).toBeLessThan(15)
    expect(out.reloaded.alpha[1]).toBeGreaterThan(240)
    expect(out.findings).toEqual([])
    expect(out.uninverted.inverted).toBe(false)
    expect(out.uninverted.filterGone).toBe(true)
    expect(out.uninverted.alpha[0]).toBeGreaterThan(240)
    expect(out.released).toEqual({ mask: false, filterGone: true })
  })

  test('the mask view and the switch-off are display only and end with the selection', async ({ page }) => {
    const id = await page.evaluate(setup)
    const out = await page.evaluate(({ id }) => {
      const c = window.svgEditor.svgCanvas
      const el = document.getElementById(id)
      const saved = c.getSvgString()
      c.selectOnly([el])
      window.svgEditor.commands.run('clipmask_view')
      const overlay = document.querySelector('#svgroot > svg.se-mask-view')
      const view = {
        viewed: c.clipMask.viewedMask() === el,
        overlay: !!overlay,
        refersToMask: overlay?.querySelector('[mask]')?.getAttribute('mask') === el.getAttribute('mask'),
        unsaved: c.getSvgString() === saved
      }
      window.svgEditor.commands.run('clipmask_disable')
      const off = {
        disabled: c.clipMask.isDisabled(el),
        computed: getComputedStyle(el).mask,
        unsaved: c.getSvgString() === saved,
        undoable: c.undoMgr.getUndoStackSize()
      }
      window.svgEditor.commands.run('clipmask_disable')
      const on = getComputedStyle(el).mask
      c.clearSelection()
      window.svgEditor.topPanel.updateContextPanel()
      return { view, off, on, ended: c.clipMask.viewedMask(), overlayGone: !document.querySelector('#svgroot > svg.se-mask-view') }
    }, { id })
    expect(out.view).toEqual({ viewed: true, overlay: true, refersToMask: true, unsaved: true })
    expect(out.off.disabled).toBe(true)
    expect(out.off.computed).toBe('none')
    expect(out.off.unsaved).toBe(true)
    expect(out.on).not.toBe('none')
    expect(out.ended).toBeNull()
    expect(out.overlayGone).toBe(true)
  })

  test('the panel shows the mask row, and its switches run the commands', async ({ page }) => {
    const id = await page.evaluate(setup)
    const out = await page.evaluate(({ id }) => {
      const c = window.svgEditor.svgCanvas
      const el = document.getElementById(id)
      c.selectOnly([el])
      window.svgEditor.topPanel.updateContextPanel()
      const row = document.getElementById('clipmask_mask_row')
      const lum = document.getElementById('clipmask_luminance')
      const before = { shown: row.style.display !== 'none', checked: lum.checked, thumbs: document.querySelectorAll('#clipmask_thumb_mask rect').length }
      lum.click()
      const after = { luminance: c.clipMask.isLuminance(el), checked: document.getElementById('clipmask_luminance').checked }
      document.getElementById('clipmask_thumb_mask').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
      const shiftClick = { disabled: c.clipMask.isDisabled(el), pressed: document.getElementById('clipmask_thumb_mask').classList.contains('pressed') }
      return { before, after, shiftClick }
    }, { id })
    expect(out.before).toEqual({ shown: true, checked: false, thumbs: 2 })
    expect(out.after).toEqual({ luminance: true, checked: true })
    expect(out.shiftClick).toEqual({ disabled: true, pressed: true })
  })
})
