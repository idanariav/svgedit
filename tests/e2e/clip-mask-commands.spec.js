import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// The clip and mask commands on what they are given besides two plain shapes: a group as the silhouette, a definition two
// objects share (a duplicated layer), a feathered mask being drawn into, a clip from another app, a turned group's thumbnail.
test.describe('Clip & mask commands', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      window.add = (element, attr) => c.addSVGElementsFromJson({ element, curStyles: false, attr: { id: c.getNextId(), ...attr } })
      // the colour the saved drawing paints at a document point
      window.pixel = async (x, y) => {
        const img = new Image()
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(c.getSvgString())
        await img.decode()
        const canvas = document.createElement('canvas')
        const { w, h } = c.getResolution()
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, w, h)
        const [r, g, b, a] = ctx.getImageData(x, y, 1, 1).data
        return a < 20 ? 'none' : r > 200 && g < 60 && b < 60 ? 'red' : g > 200 && r < 60 ? 'green' : `${r},${g},${b},${a}`
      }
    })
  })

  test('Set Clip takes a group as the silhouette, where the group put its shapes', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      const a = window.add('rect', { x: 0, y: 100, width: 50, height: 50, fill: '#0f0' })
      const b = window.add('rect', { x: 60, y: 100, width: 50, height: 50, fill: '#0f0' })
      c.selectOnly([a, b])
      c.groupSelectedElements()
      const group = c.getSelectedElements()[0]
      group.setAttribute('transform', 'translate(100 0)')
      // the top object has a transform of its own, which the silhouette undoes
      const top = window.add('rect', { x: -10, y: 90, width: 140, height: 80, fill: '#f00', transform: 'translate(100 0)' })
      c.selectOnly([group, top])
      window.svgEditor.commands.run('tool_clip_set')
      return { left: await window.pixel(120, 120), right: await window.pixel(180, 120), gap: await window.pixel(155, 120) }
    })
    expect(out).toEqual({ left: 'red', right: 'red', gap: 'none' })
  })

  test('Set Clip is refused when the lower object cannot clip; Set Mask still takes it', async ({ page }) => {
    const out = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const image = window.add('image', { x: 100, y: 100, width: 100, height: 100 })
      const top = window.add('rect', { x: 90, y: 90, width: 140, height: 140, fill: '#f00' })
      c.selectOnly([image, top])
      const enabled = (id) => window.svgEditor.commands.isEnabled(id)
      const gates = { clip: enabled('tool_clip_set') === true, mask: enabled('tool_mask_set') === true }
      c.clipMask.setClip()
      return { gates, clipped: top.hasAttribute('clip-path') }
    })
    expect(out).toEqual({ gates: { clip: false, mask: true }, clipped: false })
  })

  test('Set Clip leaves the hole of an even-odd shape, and feathering the clip keeps it', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      const donut = window.add('path', { d: 'M100 100h100v100h-100z M130 130h40v40h-40z', fill: '#0f0', 'fill-rule': 'evenodd' })
      const top = window.add('rect', { x: 90, y: 90, width: 140, height: 140, fill: '#f00' })
      c.selectOnly([donut, top])
      c.clipMask.setClip()
      // the hole shows the donut's own page: nothing
      const clip = await window.pixel(150, 150)
      c.selectOnly([top])
      c.clipMask.setFeather(1)
      return { clip, feathered: await window.pixel(150, 150), ring: await window.pixel(115, 150) }
    })
    expect(out).toEqual({ clip: 'none', feathered: 'none', ring: 'red' })
  })

  for (const [name, clip] of [
    ['in bounding-box units', '<clipPath id="c" clipPathUnits="objectBoundingBox"><circle cx="0.5" cy="0.5" r="0.4"/></clipPath>'],
    ['with its own transform', '<clipPath id="c" transform="translate(100 100)"><circle cx="50" cy="50" r="40"/></clipPath>']
  ]) {
    test(`feathering a loaded clip path ${name} keeps the object where it was`, async ({ page }) => {
      const out = await page.evaluate(async (clip) => {
        const c = window.svgEditor.svgCanvas
        c.setSvgString(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs>${clip}</defs><g class="layer"><title>L</title><rect id="r" x="100" y="100" width="100" height="100" fill="#f00" clip-path="url(#c)"/></g></svg>`)
        c.selectOnly([c.getElement('r')])
        c.clipMask.setFeather(2)
        return { inside: await window.pixel(150, 150), corner: await window.pixel(103, 103) }
      }, clip)
      expect(out).toEqual({ inside: 'red', corner: 'none' })
    })
  }

  test('changing the mask of a duplicated layer\'s object leaves the original as it was', async ({ page }) => {
    const out = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const shape = window.add('ellipse', { cx: 150, cy: 150, rx: 40, ry: 40, fill: '#0f0' })
      const top = window.add('rect', { x: 100, y: 100, width: 100, height: 100, fill: '#f00' })
      c.selectOnly([shape, top])
      c.clipMask.setClip()
      c.cloneLayer('copy')
      const copy = () => [...c.getSvgContent().querySelectorAll('g.layer:last-of-type > rect')].pop()
      const defOf = (el) => c.getElement((el.getAttribute('mask') ?? el.getAttribute('clip-path')).slice(5, -1))
      const before = defOf(top).outerHTML
      const results = {}
      const check = (name, change) => {
        c.selectOnly([copy()])
        const start = c.getSvgString()
        change()
        c.clipMask.endMaskEdit()
        results[name] = { original: defOf(top)?.outerHTML === before, own: defOf(copy()) !== defOf(top), findings: c.checkDrawing().map((f) => f.code) }
        const end = c.getSvgString()
        c.undoMgr.undo()
        results[name].undone = c.getSvgString() === start
        c.undoMgr.redo()
        results[name].redone = c.getSvgString() === end
        c.undoMgr.undo()
      }
      check('feather', () => c.clipMask.setFeather(5))
      // the same with a mask both use
      c.selectOnly([top])
      c.clipMask.releaseClipMask()
      const again = window.add('ellipse', { cx: 150, cy: 150, rx: 40, ry: 40, fill: '#0f0' })
      top.parentElement.prepend(again)
      c.selectOnly([again, top])
      c.clipMask.setMask()
      c.clipMask.setInverted(true)
      copy().removeAttribute('clip-path')
      copy().setAttribute('mask', top.getAttribute('mask'))
      const masked = defOf(top).outerHTML
      const filter = () => c.getElement(defOf(top).firstElementChild.getAttribute('filter').slice(5, -1))?.outerHTML
      const flip = filter()
      const same = () => defOf(top).outerHTML === masked && filter() === flip
      for (const [name, change] of [
        ['luminance', () => c.clipMask.setLuminance(true)],
        ['uninvert', () => c.clipMask.setInverted(false)],
        ['edit', () => c.clipMask.editMask(copy())]
      ]) {
        c.selectOnly([copy()])
        change()
        c.clipMask.endMaskEdit()
        results[name] = { original: same(), own: defOf(copy()) !== defOf(top), findings: c.checkDrawing().map((f) => f.code) }
        c.undoMgr.undo()
      }
      return results
    })
    const kept = { original: true, own: true, findings: [] }
    expect(out).toEqual({ feather: { ...kept, undone: true, redone: true }, luminance: kept, uninvert: kept, edit: kept })
  })

  for (const px of [6, -6]) {
    test(`a shape drawn into a mask feathered by ${px} is feathered too, in the step that drew it`, async ({ page }) => {
      const set = await page.evaluate((px) => {
        const c = window.svgEditor.svgCanvas
        const shape = window.add('ellipse', { cx: 150, cy: 150, rx: 40, ry: 40, fill: '#0f0' })
        const top = window.add('rect', { x: 100, y: 100, width: 300, height: 100, fill: '#f00' })
        c.selectOnly([shape, top])
        c.clipMask.setMask()
        c.clipMask.setFeather(px)
        c.clipMask.editMask(top)
        c.setMode('rect')
        return top.id
      }, px)
      await page.evaluate(() => window.svgEditor.automation.pointer([{ kind: 'drag', x: 250, y: 120, to: { x: 300, y: 170 } }]))
      const out = await page.evaluate((id) => {
        const c = window.svgEditor.svgCanvas
        const shapes = () => [...c.clipMask.maskOf(c.getElement(id)).children].map((n) => /blur\(/.test(n.getAttribute('style') ?? ''))
        const drawn = shapes()
        c.undoMgr.undo()
        const undone = shapes()
        c.undoMgr.redo()
        return { drawn, undone, redone: shapes() }
      }, set)
      expect(out).toEqual({ drawn: [true, true], undone: [true], redone: [true, true] })
    })
  }

  test('Set Mask drops the strokes inside a group silhouette and fills its unfilled shapes', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      const a = window.add('rect', { x: 100, y: 100, width: 50, height: 50, fill: 'none', stroke: '#000', 'stroke-width': 2 })
      const b = window.add('rect', { x: 160, y: 100, width: 50, height: 50, fill: 'none', stroke: '#000', 'stroke-width': 2 })
      c.selectOnly([a, b])
      c.groupSelectedElements()
      const group = c.getSelectedElements()[0]
      const top = window.add('rect', { x: 90, y: 90, width: 140, height: 80, fill: '#f00' })
      c.selectOnly([group, top])
      c.clipMask.setMask()
      return window.pixel(125, 125)
    })
    expect(out).toBe('red')
  })

  test('the object thumbnail shows an object inside a moved group', async ({ page }) => {
    const id = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const shape = window.add('ellipse', { cx: 150, cy: 150, rx: 40, ry: 40, fill: '#0f0' })
      const top = window.add('rect', { x: 100, y: 100, width: 100, height: 100, fill: '#f00' })
      c.selectOnly([shape, top])
      c.clipMask.setMask()
      const other = window.add('rect', { x: 10, y: 10, width: 10, height: 10, fill: '#f00' })
      c.selectOnly([top, other])
      c.groupSelectedElements()
      const group = c.getSelectedElements()[0]
      group.setAttribute('transform', 'translate(200 100)')
      c.setContext(group)
      c.selectOnly([top])
      c.call('changed', [top])
      return top.id
    })
    expect(id).toBeTruthy()
    await expect.poll(() => page.evaluate(() => {
      const [x, y, w, h] = (document.querySelector('#clipmask_thumb_object').getAttribute('viewBox') ?? '0 0 0 0').split(' ').map(Number)
      // the masked rect is at 300..400 × 200..300 in the document
      return x <= 300 && y <= 200 && x + w >= 400 && y + h >= 300 && w < 140
    })).toBe(true)
  })
})
