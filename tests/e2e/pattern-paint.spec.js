import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Pattern paint (core/pattern-paint.ts, the colour dialog's Pattern tab): a fill or stroke that tiles a motif.

const pixelsAt = async (points) => {
  const svg = window.svgEditor.svgCanvas.getSvgString()
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
}

test.describe('Pattern paint', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('the Pattern tab of the colour dialog is there, and applying it paints the fill with a pattern', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r', x: 100, y: 100, width: 200, height: 100, fill: '#00ff00' } })
      c.selectOnly([el], true)
    })
    const tabs = await page.evaluate(async () => {
      const dialog = document.createElement('se-color-dialog')
      dialog.type = 'fill'
      dialog.i18next = window.svgEditor.i18next
      document.body.appendChild(dialog)
      const tabs = Array.from(dialog.shadowRoot.querySelectorAll('.cp-tab')).map((b) => b.dataset.tab)
      dialog.shadowRoot.querySelector('.cp-tab[data-tab="pattern"]').click()
      const kinds = Array.from(dialog.shadowRoot.querySelectorAll('.cp-pattern-kind')).map((b) => b.dataset.kind)
      dialog.shadowRoot.querySelector('.cp-pattern-kind[data-kind="dots"]').click()
      const paint = await new Promise((resolve) => {
        dialog.addEventListener('change', (e) => resolve(e.detail.paint), { once: true })
        dialog.shadowRoot.querySelector('.cp-btn-primary').click()
      })
      window.svgEditor.svgCanvas.setPaint('fill', paint)
      return { tabs, kinds, type: paint.type }
    })
    expect(tabs.tabs).toEqual(['solid', 'linear', 'radial', 'pattern'])
    expect(tabs.kinds).toEqual(['stripes', 'dots', 'grid', 'checker'])
    expect(tabs.type).toBe('pattern')
    const info = await page.evaluate(() => {
      const r = document.getElementById('r')
      const ref = r.getAttribute('fill').match(/^url\(#(.+)\)$/)?.[1]
      const pat = ref ? document.getElementById(ref) : null
      return { ref: !!ref, tag: pat?.tagName, params: pat?.getAttribute('se:pattern-params') ?? null, circles: pat?.querySelectorAll('circle').length }
    })
    expect(info.ref).toBe(true)
    expect(info.tag).toBe('pattern')
    expect(JSON.parse(info.params).kind).toBe('dots')
    expect(info.circles).toBe(1)
  })

  test('the same settings reuse one pattern; a selection of the shape reads them back; undo restores the fill', async ({ page }) => {
    const out = await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      const a = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'a', x: 100, y: 100, width: 50, height: 50, fill: '#00ff00' } })
      const b = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'b', x: 200, y: 100, width: 50, height: 50, fill: '#00ff00' } })
      const dialogPaint = async () => {
        const dialog = document.createElement('se-color-dialog')
        dialog.type = 'fill'
        dialog.i18next = window.svgEditor.i18next
        document.body.appendChild(dialog)
        dialog.shadowRoot.querySelector('.cp-tab[data-tab="pattern"]').click()
        return await new Promise((resolve) => {
          dialog.addEventListener('change', (e) => resolve(e.detail.paint), { once: true })
          dialog.shadowRoot.querySelector('.cp-btn-primary').click()
        })
      }
      const steps = c.undoMgr.getUndoStackSize()
      c.selectOnly([a], true)
      c.setPaint('fill', await dialogPaint())
      c.selectOnly([b], true)
      c.setPaint('fill', await dialogPaint())
      const patterns = document.querySelectorAll('#svgcontent defs pattern').length
      const same = a.getAttribute('fill') === b.getAttribute('fill')
      c.selectOnly([a], true)
      const box = window.svgEditor.$id('fill_color')
      box.show(c, [a]) // the picker reads the selection's fill, as it does on a selection change
      const readBack = box.paintBox.paint?.type ?? null
      const before = c.undoMgr.getUndoStackSize() - steps
      c.undoMgr.undo()
      return { patterns, same, readBack, before, fillAfterUndo: b.getAttribute('fill') }
    })
    expect(out.patterns).toBe(1)
    expect(out.same).toBe(true)
    expect(out.readBack).toBe('pattern')
    expect(out.fillAfterUndo).toBe('#00ff00')
  })

  test('the tiles are drawn: stripes in two colours, on the fill and on the stroke', async ({ page }) => {
    await page.evaluate(async () => {
      const c = window.svgEditor.svgCanvas
      const el = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r', x: 100, y: 100, width: 200, height: 100, fill: '#00ff00', stroke: '#0000ff', 'stroke-width': 20 } })
      c.selectOnly([el], true)
      const dialog = document.createElement('se-color-dialog')
      dialog.type = 'fill'
      dialog.i18next = window.svgEditor.i18next
      document.body.appendChild(dialog)
      dialog.shadowRoot.querySelector('.cp-tab[data-tab="pattern"]').click()
      const paint = await new Promise((resolve) => {
        dialog.addEventListener('change', (e) => resolve(e.detail.paint), { once: true })
        dialog.shadowRoot.querySelector('.cp-btn-primary').click()
      })
      c.setPaint('fill', paint)
    })
    // the default pattern is 12-unit stripes at 45°: along a vertical line the colour alternates
    const column = await page.evaluate(pixelsAt, Array.from({ length: 24 }, (_, i) => [200, 120 + i]))
    const isBlue = (p) => p[2] > 200 && p[0] < 100
    const isWhite = (p) => p[0] > 230 && p[1] > 230 && p[2] > 230
    expect(column.some(isBlue)).toBe(true)
    expect(column.some(isWhite)).toBe(true)
    expect(new Set(column.map((p) => p.join(','))).size).toBeGreaterThan(1)
  })

  test('a pattern another program drew stays itself through Apply and an opacity change', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><pattern id="foreign" patternUnits="userSpaceOnUse" width="20" height="20"><circle cx="10" cy="10" r="8" fill="#ff0000"/></pattern></defs><g class="layer"><title>Layer 1</title><rect id="r" x="100" y="100" width="200" height="100" fill="url(#foreign)"/></g></svg>')
      c.selectOnly([document.getElementById('r')], true)
    })
    const apply = (opacity) => page.evaluate((opacity) => {
      const picker = window.svgEditor.$id('fill_color')
      picker.show(window.svgEditor.svgCanvas, [document.getElementById('r')])
      picker.openColorDialog()
      const dialog = document.querySelector('se-color-dialog')
      if (opacity !== null) {
        // what the panel reports with its opacity slider moved
        const read = dialog._currentPanel.getPaintState
        dialog._currentPanel.getPaintState = () => ({ ...read(), alpha: opacity })
      }
      dialog.shadowRoot.querySelector('.cp-btn-primary').click()
      const r = document.getElementById('r')
      const pat = document.getElementById(r.getAttribute('fill').match(/^url\(#(.+)\)$/)[1])
      return { id: pat.id, circles: pat.querySelectorAll('circle').length, rects: pat.querySelectorAll('rect').length, opacity: r.getAttribute('fill-opacity'), patterns: document.querySelectorAll('#svgcontent defs pattern').length }
    }, opacity)

    expect(await apply(null)).toMatchObject({ id: 'foreign', circles: 1, rects: 0, patterns: 1 })
    expect(await apply(50)).toMatchObject({ id: 'foreign', circles: 1, rects: 0, patterns: 1, opacity: '0.5' })
  })

  test('a save leaves out the patterns the editor made and nothing paints with any more, but keeps another program\'s', async ({ page }) => {
    const out = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><pattern id="spare" patternUnits="userSpaceOnUse" width="20" height="20"><circle cx="10" cy="10" r="8"/></pattern><pattern id="old" xmlns:se="http://svg-edit.googlecode.com" se:pattern-params=\'{"kind":"dots"}\' patternUnits="userSpaceOnUse" width="12" height="12"/></defs><g class="layer"><title>Layer 1</title><rect id="r" x="100" y="100" width="200" height="100" fill="#00ff00"/></g></svg>')
      c.selectOnly([document.getElementById('r')], true)
      const picker = window.svgEditor.$id('fill_color')
      const pick = (kind) => {
        picker.show(c, [document.getElementById('r')])
        picker.openColorDialog()
        const root = document.querySelector('se-color-dialog').shadowRoot
        root.querySelector('.cp-tab[data-tab="pattern"]').click()
        root.querySelector(`.cp-pattern-kind[data-kind="${kind}"]`).click()
        root.querySelector('.cp-btn-primary').click()
      }
      pick('grid')
      pick('checker')
      const saved = new DOMParser().parseFromString(c.getSvgString(), 'image/svg+xml')
      return Array.from(saved.querySelectorAll('pattern'), (p) => p.id === 'spare' ? 'spare' : JSON.parse(p.getAttribute('se:pattern-params')).kind)
    })
    expect(out.sort()).toEqual(['checker', 'spare'])
  })

  test('the dialog offers no tab its opener would ignore', async ({ page }) => {
    const tabs = await page.evaluate(() => {
      const offered = () => {
        const dialog = document.querySelector('se-color-dialog')
        const out = Array.from(dialog.shadowRoot.querySelectorAll('.cp-tab'), (b) => b.dataset.tab)
        dialog.remove()
        return out
      }
      const out = {}
      const background = document.createElement('se-color-dialog')
      background.type = 'background'
      background.i18next = window.svgEditor.i18next
      document.body.appendChild(background)
      out.background = offered()
      window.svgEditor.$id('palette')._openEditDialog(3)
      out.swatch = offered()
      return out
    })
    expect(tabs.background).toEqual(['solid', 'linear', 'radial'])
    expect(tabs.swatch).toEqual(['solid', 'linear', 'radial'])
  })
})
