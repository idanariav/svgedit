import { test, expect } from './fixtures.js'
import { setSvgSource, visitAndApproveStorage } from './helpers.js'

// Dispatches a synthetic mousedown -> mousemove -> mouseup sequence directly on
// #svgcanvas (the element event.js actually binds to), so the drag is exact and
// doesn't depend on real OS pointer movement or viewport visibility.
async function dragArmedShape (page, { from, to, shiftKey = false }) {
  await page.evaluate(({ from, to, shiftKey }) => {
    const svgcanvas = document.querySelector('#svgcanvas')
    const rootRect = document.querySelector('#svgroot').getBoundingClientRect()
    const content = document.querySelector('#svgcontent')
    const zoom = window.svgEditor.svgCanvas.getZoom()
    const ox = rootRect.left + Number(content.getAttribute('x'))
    const oy = rootRect.top + Number(content.getAttribute('y'))
    const toClient = (pt) => ({ clientX: ox + pt.x * zoom, clientY: oy + pt.y * zoom })
    const fire = (type, pt) => {
      svgcanvas.dispatchEvent(new MouseEvent(type, {
        bubbles: true, cancelable: true, view: window, button: 0, shiftKey, ...toClient(pt)
      }))
    }
    fire('mousedown', from)
    fire('mousemove', to)
    fire('mouseup', to)
  }, { from, to, shiftKey })
  // Let the post-mouseup opacity-restore/select-new timeout (up to ~200ms) settle.
  await page.waitForTimeout(300)
}

test.describe('Shapes and images', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => window.svgEditor.setConfig({ gridSnapping: false }))
  })

  test('renders a shape and image', async ({ page }) => {
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer">
        <title>Layer 1</title>
        <rect id="svg_1" x="50" y="50" width="80" height="80" fill="#00ff00" />
        <image id="svg_2" href="./images/logo.svg" x="150" y="150" width="80" height="80" />
      </g>
    </svg>`)
    // Scoped to #svgcontent: a bare id locator pierces every shadow root on the
    // page, and several unrelated icon/marker templates happen to reuse the
    // same generic ids (svg_1, svg_2, ...), making an unscoped lookup ambiguous.
    await expect(page.locator('#svgcontent #svg_1')).toHaveAttribute('width', /.+/)
    await expect(page.locator('#svgcontent #svg_2')).toHaveAttribute('href', './images/logo.svg')
    await page.locator('#svgcontent #svg_2').click()
  })

  test.describe('shape library drag-insert proportion lock', () => {
    // Source shape is 200x100 (2:1). Dragging a 200x400 box distorts it unless
    // Shift is held, in which case it should scale down uniformly to preserve 2:1.
    const from = { x: 50, y: 50 }
    const to = { x: 250, y: 450 }

    test('built-in shape: default drag resizes freely (no aspect lock)', async ({ page }) => {
      await page.evaluate(() => window.svgEditor.armShapeInsert({ draw: 'M0,0 L200,0 L200,100 L0,100 Z' }))
      await dragArmedShape(page, { from, to, shiftKey: false })

      const ratio = await page.evaluate(() => {
        const el = window.svgEditor.svgCanvas.getSelectedElements()[0]
        const bbox = el.getBBox()
        return bbox.width / bbox.height
      })
      expect(ratio).toBeCloseTo(0.5, 1) // 200 wide x 400 tall, matches the drag box
    })

    test('built-in shape: Shift+drag preserves the original aspect ratio', async ({ page }) => {
      await page.evaluate(() => window.svgEditor.armShapeInsert({ draw: 'M0,0 L200,0 L200,100 L0,100 Z' }))
      await dragArmedShape(page, { from, to, shiftKey: true })

      const ratio = await page.evaluate(() => {
        const el = window.svgEditor.svgCanvas.getSelectedElements()[0]
        const bbox = el.getBBox()
        return bbox.width / bbox.height
      })
      expect(ratio).toBeCloseTo(2, 1) // locked to the source shape's 2:1 ratio
    })

    test('user shape: Shift+drag preserves the original aspect ratio', async ({ page }) => {
      await page.evaluate(() => window.svgEditor.armShapeInsert({
        isUserShape: true,
        svgContent: '<rect width="200" height="100" fill="#ff0000"/>',
        bbox: { x: 0, y: 0, width: 200, height: 100 }
      }))
      await dragArmedShape(page, { from, to, shiftKey: true })

      const ratio = await page.evaluate(() => {
        const el = window.svgEditor.svgCanvas.getSelectedElements()[0]
        const bbox = el.getBBox()
        return bbox.width / bbox.height
      })
      expect(ratio).toBeCloseTo(2, 1)
    })
  })

  // A saved single element keeps its own transform, and its saved bbox is
  // measured with it. Insertion used to overwrite that transform, landing the
  // shape off the drag box by the lost offset times the drag scale.
  test('user shape with its own transform lands in the drag box', async ({ page }) => {
    await page.evaluate(() => window.svgEditor.armShapeInsert({
      isUserShape: true,
      svgContent: '<g transform="translate(-200,-900)"><rect x="300" y="1000" width="100" height="50" fill="#ff0000"/></g>',
      bbox: { x: 100, y: 100, width: 100, height: 50 }
    }))
    await dragArmedShape(page, { from: { x: 50, y: 60 }, to: { x: 350, y: 210 } })

    const box = await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      const b = canv.getStrokedBBox(canv.getSelectedElements())
      return { x: b.x, y: b.y, width: b.width, height: b.height }
    })
    expect(box.x).toBeCloseTo(50, 0)
    expect(box.y).toBeCloseTo(60, 0)
    expect(box.width).toBeCloseTo(300, 0)
    expect(box.height).toBeCloseTo(150, 0)
  })

  test('saving over an existing shape asks in the dialog, never with a native confirm, and overwrites on the second Save', async ({ page }) => {
    const native = []
    await page.evaluate(() => {
      window.__saveLog = []
      window.svgEditor.setDebugLogger((event, detail) => { if (event === 'shape-library-save') window.__saveLog.push(detail) })
    })
    page.on('dialog', async (d) => { native.push(d.type()); await d.dismiss() })
    await page.evaluate(() => localStorage.setItem('svg-edit-user-shapes', JSON.stringify({
      categories: ['object'],
      shapes: { object: { Candle: { svgContent: '<rect id="old" width="5" height="5"/>', bbox: { x: 0, y: 0, width: 5, height: 5 } } } },
      categoryLabels: {},
      hidden: []
    })))
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <rect id="svg_1" x="50" y="50" width="80" height="80" fill="#888888" />
      </g>
    </svg>`)
    const savedSvg = () => page.evaluate(() => JSON.parse(localStorage.getItem('svg-edit-user-shapes')).shapes.object.Candle.svgContent)
    const save = async () => {
      await page.evaluate(() => {
        const canv = window.svgEditor.svgCanvas
        canv.selectOnly([canv.getElement('svg_1')])
        window.svgEditor.commands.run('add_to_shape_library')
      })
      const dialog = page.locator('dialog:has(#_asl_label)')
      await dialog.locator('#_asl_label').fill('Candle')
      await dialog.locator('#_asl_cat_select').selectOption('object')
      return dialog
    }

    // first Save only asks; Cancel leaves the old shape
    let dialog = await save()
    await dialog.locator('#_asl_ok').click()
    await expect(dialog.locator('#_asl_overwrite')).toContainText('already exists')
    await expect(dialog.locator('#_asl_ok')).toHaveText('Overwrite')
    expect(await savedSvg()).toContain('id="old"')
    await dialog.locator('#_asl_cancel').click()
    await expect(dialog).toHaveCount(0)
    expect(await savedSvg()).toContain('id="old"')

    // changing the label takes the question back; the second Save on the same name overwrites
    dialog = await save()
    await dialog.locator('#_asl_ok').click()
    await dialog.locator('#_asl_label').fill('Candle 2')
    await expect(dialog.locator('#_asl_ok')).toHaveText('Save')
    await dialog.locator('#_asl_label').fill('Candle')
    await dialog.locator('#_asl_ok').click()
    await dialog.locator('#_asl_ok').click()
    await expect(dialog).toHaveCount(0)
    expect(await savedSvg()).toContain('id="svg_1"')
    expect(native).toEqual([])
    expect(await page.evaluate(() => window.__saveLog)).toEqual([expect.objectContaining({ label: 'Candle', category: 'object', overwrote: true, stored: true })])
  })

  test('a shape saved with aliases is found in the library by an alias', async ({ page }) => {
    await page.evaluate(() => localStorage.removeItem('svg-edit-user-shapes'))
    await setSvgSource(page, `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <g class="layer"><title>Layer 1</title>
        <rect id="svg_1" x="50" y="50" width="80" height="80" fill="#888888" />
      </g>
    </svg>`)
    await page.evaluate(() => {
      const canv = window.svgEditor.svgCanvas
      canv.selectOnly([canv.getElement('svg_1')])
      window.svgEditor.commands.run('add_to_shape_library')
    })

    const dialog = page.locator('dialog:has(#_asl_label)')
    await dialog.locator('#_asl_label').fill('stone')
    await dialog.locator('#_asl_aliases').fill('rock,  Boulder , rock')
    await dialog.locator('#_asl_cat_select').selectOption('__new__')
    await dialog.locator('#_asl_cat_new').fill('Nature')
    await dialog.locator('#_asl_ok').click()
    await expect(dialog).toHaveCount(0)

    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('svg-edit-user-shapes')).shapes.nature.stone.aliases)
    expect(saved).toEqual(['rock', 'Boulder'])

    // Saving again: typing the alias suggests the existing name, and picking it
    // pre-fills that shape's aliases so an overwrite keeps them.
    await page.evaluate(() => window.svgEditor.commands.run('add_to_shape_library'))
    await dialog.locator('#_asl_label').fill('boul')
    const suggestion = dialog.locator('#_asl_label_menu li').first()
    await expect(suggestion).toHaveText(/^stone\s*· Boulder$/)
    await suggestion.dispatchEvent('mousedown')
    await expect(dialog.locator('#_asl_label')).toHaveValue('stone')
    await expect(dialog.locator('#_asl_aliases')).toHaveValue('rock, Boulder')
    await dialog.locator('#_asl_cancel').click()

    const found = await page.evaluate(async () => {
      const lib = document.getElementById('tool_shapelib')
      await lib._openModal()
      const input = lib.shadowRoot.querySelector('.sl-modal .sl-search input')
      input.value = 'boulder'
      input.dispatchEvent(new Event('input'))
      await new Promise(resolve => setTimeout(resolve, 300))
      return [...lib.shadowRoot.querySelectorAll('#sl-shapes-area .sl-tile')].map(t => t.dataset.id)
    })
    expect(found).toEqual(['stone'])
  })
})
