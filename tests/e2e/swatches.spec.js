import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Palette links (core/swatches.ts): an object painted from a palette colour follows that colour when the palette is edited.

test.describe('Palette links', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'a', x: 10, y: 10, width: 40, height: 40, fill: '#00ff00' } })
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'b', x: 80, y: 10, width: 40, height: 40, fill: '#00ff00' } })
    })
  })

  test('a palette click paints and links in one undo step; editing the colour recolours the linked objects', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      const palette = ed.$id('palette')
      const fill = (id) => document.getElementById(id).getAttribute('fill')
      const slot = (i) => palette.shadowRoot.querySelector(`.palette_item[data-index="${i}"]`)
      c.selectOnly([document.getElementById('a'), document.getElementById('b')], true)
      const steps = c.undoMgr.getUndoStackSize()
      slot(6).click() // #ef4444
      const painted = [fill('a'), fill('b')]
      const link = document.getElementById('a').getAttribute('se:fill-swatch')
      const oneStep = c.undoMgr.getUndoStackSize() - steps
      // b is darkened by hand afterwards: it no longer holds the palette colour
      document.getElementById('b').setAttribute('fill', '#b91c1c')
      palette._changeColors(() => { palette._overrides[6] = '#0000ff' })
      const edited = [fill('a'), fill('b')]
      const letGo = document.getElementById('b').hasAttribute('se:fill-swatch')
      c.undoMgr.undo()
      return { painted, link, oneStep, edited, letGo, undone: fill('a') }
    })
    expect(out.painted).toEqual(['#ef4444', '#ef4444'])
    expect(out.link).toBe('p6')
    expect(out.oneStep).toBe(1)
    expect(out.edited).toEqual(['#0000ff', '#b91c1c'])
    expect(out.letGo).toBe(false)
    expect(out.undone).toBe('#ef4444')
  })

  test('the swatch_apply command paints the selection from a slot, for the stroke too', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      ed.svgCanvas.selectOnly([document.getElementById('a')], true)
      ed.commands.run('swatch_apply', { slot: 'p1', prop: 'stroke' })
      const a = document.getElementById('a')
      return { stroke: a.getAttribute('stroke'), link: a.getAttribute('se:stroke-swatch'), unknown: ed.commands.tryRun?.('swatch_apply', { slot: 'p999' }) }
    })
    expect(out.stroke).toBe('#111827')
    expect(out.link).toBe('p1')
  })

  test('the "none" slot paints without a link', async ({ page }) => {
    const link = await page.evaluate(() => {
      const ed = window.svgEditor
      ed.svgCanvas.selectOnly([document.getElementById('a')], true)
      ed.$id('palette').shadowRoot.querySelector('.palette_item[data-index="0"]').click()
      return document.getElementById('a').hasAttribute('se:fill-swatch')
    })
    expect(link).toBe(false)
  })

  test('a swatch picked with nothing selected links what is drawn next, and follows its slot', async ({ page }) => {
    const out = await page.evaluate(() => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      const palette = ed.$id('palette')
      const draw = (id) => c.addSVGElementsFromJson({ element: 'rect', curStyles: true, attr: { id, x: 10, y: 10, width: 9, height: 9 } })
      c.clearSelection()
      palette.shadowRoot.querySelector('.palette_item[data-index="6"]').click()
      const link = draw('n1').getAttribute('se:fill-swatch')
      c.clearSelection()
      palette._changeColors(() => { palette._overrides[6] = '#0000ff' })
      const next = draw('n2')
      const followed = [document.getElementById('n1').getAttribute('fill'), next.getAttribute('fill'), next.getAttribute('se:fill-swatch')]
      c.setColor('fill', '#123456') // a colour of its own is linked to nothing
      return { link, followed, own: draw('n3').hasAttribute('se:fill-swatch') }
    })
    expect(out).toEqual({ link: 'p6', followed: ['#0000ff', '#0000ff', 'p6'], own: false })
  })

  // A link names a paint, and goes where that paint goes (VectorCraft keeps it inside the paint value).
  test.describe('a paint that moves takes its link', () => {
    test.beforeEach(async ({ page }) => {
      await page.evaluate(() => {
        const ed = window.svgEditor
        const c = ed.svgCanvas
        const get = (id) => document.getElementById(id)
        window.sw = {
          get,
          // slot p6 (#ef4444) onto the stroke (Alt-click) or the fill of `id`
          pick: (id, stroke) => {
            c.selectOnly([get(id)], true)
            ed.$id('palette').shadowRoot.querySelector('.palette_item[data-index="6"]')
              .dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: stroke }))
          },
          edit: (hex) => ed.$id('palette')._changeColors(() => { ed.$id('palette')._overrides[6] = hex }),
          line: () => c.addSVGElementsFromJson({ element: 'path', attr: { id: 'w', d: 'M10 100 L200 100', fill: 'none', stroke: '#000000', 'stroke-width': 10 } }),
          state: (el) => ['fill', 'stroke', 'se:fill-swatch', 'se:stroke-swatch'].map((n) => el.getAttribute(n))
        }
      })
    })

    for (const [name, apply] of [['a taper', 'taper'], ['a width profile', 'profile']]) {
      test(`${name}: the outline follows the colour, and removing it gives the stroke the link back`, async ({ page }) => {
        const out = await page.evaluate((how) => {
          const { get, pick, edit, line, state } = window.sw
          const c = window.svgEditor.svgCanvas
          const run = () => how === 'taper' ? c.applyTaperStroke({ start: 100, end: 10 }) : c.applyWidthProfile([[0, 0, 0], [1, 1, 1]])
          line()
          pick('w', true)
          const before = get('w').outerHTML
          run()
          c.undoMgr.undo()
          const undone = get('w').outerHTML === before
          c.undoMgr.redo()
          c.selectOnly([get('w')], true)
          const applied = state(get('w'))
          run() // a second setting keeps the link where it is
          edit('#0000ff')
          const edited = state(get('w'))
          c.removeTaperStroke()
          const removed = state(get('w'))
          // saved and opened again, the moved link is still one the palette reaches
          const reopened = c.setSvgString(c.getSvgString())
          edit('#00ff00')
          return { undone, reopened, applied, edited, removed, after: state(get('w')) }
        }, apply)
        expect([out.undone, out.reopened]).toEqual([true, true])
        expect(out.applied).toEqual(['#ef4444', 'none', 'p6', null])
        expect(out.edited).toEqual(['#0000ff', 'none', 'p6', null])
        expect(out.removed).toEqual(['none', '#0000ff', null, 'p6'])
        expect(out.after).toEqual(['none', '#00ff00', null, 'p6'])
      })
    }

    test('Stroke to Path: the outline is linked as the stroke was, the fill kept beside it is not', async ({ page }) => {
      const out = await page.evaluate(() => {
        const { get, pick, edit, state } = window.sw
        const c = window.svgEditor.svgCanvas
        c.addSVGElementsFromJson({ element: 'rect', attr: { id: 's', x: 150, y: 100, width: 50, height: 50, fill: '#000000', stroke: '#000000', 'stroke-width': 6 } })
        c.addSVGElementsFromJson({ element: 'line', attr: { id: 'l', x1: 10, y1: 200, x2: 200, y2: 200, stroke: '#000000', 'stroke-width': 6 } })
        pick('s', true)
        c.strokeToPath()
        pick('l', true)
        c.strokeToPath()
        edit('#0000ff')
        const [fill, outline] = get('s').parentElement.children
        return { fill: state(fill), outline: state(outline), alone: state(get('l')) }
      })
      expect(out.fill).toEqual(['#000000', 'none', null, null])
      expect(out.outline).toEqual(['#0000ff', 'none', 'p6', null])
      expect(out.alone).toEqual(['#0000ff', 'none', 'p6', null])
    })

    test('Scribble strokes with the fill colour and its link, and gives both back', async ({ page }) => {
      const out = await page.evaluate(() => {
        const { get, pick, edit, state } = window.sw
        const c = window.svgEditor.svgCanvas
        c.addSVGElementsFromJson({ element: 'rect', attr: { id: 's', x: 150, y: 100, width: 80, height: 60, fill: '#000000', stroke: '#000000' } })
        // the stroke keeps a link of its own through the effect
        pick('s', true)
        window.svgEditor.$id('palette').shadowRoot.querySelector('.palette_item[data-index="7"]').click()
        c.applyLiveEffects([{ name: 'scribble' }])
        const scribbled = state(get('s'))
        window.svgEditor.$id('palette')._changeColors(() => { window.svgEditor.$id('palette')._overrides[7] = '#0000ff' })
        const edited = state(get('s'))
        c.removeLiveEffects()
        const removed = state(get('s'))
        edit('#00ff00')
        const restroked = state(get('s'))
        pick('s', false)
        c.applyLiveEffects([{ name: 'scribble' }])
        c.expandLiveEffects()
        edit('#ff00ff')
        return { scribbled, edited, removed, restroked, expanded: state(get('s')) }
      })
      expect(out.scribbled).toEqual(['none', '#f97316', null, 'p7'])
      expect(out.edited).toEqual(['none', '#0000ff', null, 'p7'])
      expect(out.removed).toEqual(['#0000ff', '#ef4444', 'p7', 'p6'])
      expect(out.restroked).toEqual(['#0000ff', '#00ff00', 'p7', 'p6'])
      // the pick painted the fill from p6 again; expanded, it is the hatch lines' stroke
      expect(out.expanded).toEqual(['none', '#ff00ff', null, 'p6'])
    })
  })

  test('the Recent row follows an edit of a palette colour', async ({ page }) => {
    const recent = () => page.evaluate(() => [...window.svgEditor.$id('palette').$recent.children].map((s) => s.dataset.rgb))
    await page.evaluate(() => {
      const ed = window.svgEditor
      ed.svgCanvas.selectOnly([document.getElementById('a'), document.getElementById('b')], true)
      ed.$id('palette').shadowRoot.querySelector('.palette_item[data-index="6"]').click()
    })
    await expect.poll(recent).toEqual(['#ef4444'])
    await page.evaluate(() => window.svgEditor.$id('palette')._changeColors(() => { window.svgEditor.$id('palette')._overrides[6] = '#0000ff' }))
    await expect.poll(recent).toEqual(['#0000ff'])
  })
})
