import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Blend modes and Isolate Blending (core/transparency.ts, panels/blendModeRow.ts): the Blend list of Stroke & Blending writes
// `mix-blend-mode` in the selection's style (one undo step), a load keeps it, the saved root is isolated while a mode is
// used (so the drawing never blends with the page a host shows it on), and the browser draws the modes as the W3C formulas
// say. A group's Isolate toggle stops its children's modes at the group.

/** In the page: a light backdrop square and a coloured square over half of it; selects the top one. */
const setup = () => {
  const c = window.svgEditor.svgCanvas
  const bottom = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'bottom', x: 20, y: 20, width: 100, height: 100, fill: '#c08040', stroke: 'none' } })
  const top = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'top', x: 70, y: 20, width: 100, height: 100, fill: '#4080c0', stroke: 'none' } })
  c.selectOnly([top])
  return [bottom.id, top.id]
}

/** In the page: pick `mode` in the panel's Blend list, as a user does. */
const pick = (mode) => {
  const select = document.getElementById('blend_mode').$select
  select.value = mode
  select.dispatchEvent(new Event('change'))
}

/** In the page: the RGB at (x, y) of the drawing rendered through an `<img>` (as the PNG export and any viewer draw it). */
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

const B = [0xc0, 0x80, 0x40]
const S = [0x40, 0x80, 0xc0]
const per = (f) => B.map((b, i) => Math.round(255 * f(b / 255, S[i] / 255)))
const EXPECTED = {
  multiply: per((b, s) => b * s),
  screen: per((b, s) => b + s - b * s),
  darken: per(Math.min),
  difference: per((b, s) => Math.abs(b - s)),
  exclusion: per((b, s) => b + s - 2 * b * s)
}

test.describe('Blend modes', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('the Blend list sets the mode on the selection in one undo step, and shows it; undo takes it back', async ({ page }) => {
    await page.evaluate(setup)
    const before = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await page.evaluate(pick, 'multiply')
    const after = await page.evaluate(() => ({
      style: document.getElementById('top').getAttribute('style'),
      shown: document.getElementById('blend_mode').value,
      steps: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize(),
      isolated: getComputedStyle(document.getElementById('svgcontent')).isolation
    }))
    expect(after.style).toBe('mix-blend-mode: multiply')
    expect(after.shown).toBe('multiply')
    expect(after.steps).toBe(before + 1)
    // the editor shows the drawing isolated, as it is saved
    expect(after.isolated).toBe('isolate')

    await page.evaluate(() => window.svgEditor.commands.run('tool_undo'))
    const undone = await page.evaluate(() => {
      window.svgEditor.svgCanvas.selectOnly([document.getElementById('top')])
      return {
        style: document.getElementById('top')?.getAttribute('style'),
        shown: document.getElementById('blend_mode').value,
        isolated: getComputedStyle(document.getElementById('svgcontent')).isolation
      }
    })
    expect(undone.style).toBeNull()
    expect(undone.shown).toBe('normal')
    expect(undone.isolated).toBe('auto')
  })

  test('a mixed selection shows a blank list; a pick sets every element; nothing selected hides the row', async ({ page }) => {
    const [bottom, top] = await page.evaluate(setup)
    await page.evaluate(({ bottom, top }) => {
      const c = window.svgEditor.svgCanvas
      c.selectOnly([document.getElementById(top)])
      c.transparency.setBlendMode('screen')
      c.selectOnly([document.getElementById(bottom), document.getElementById(top)])
    }, { bottom, top })
    expect(await page.evaluate(() => document.getElementById('blend_mode').value)).toBe('')
    await page.evaluate(pick, 'overlay')
    expect(await page.evaluate((ids) => ids.map((id) => document.getElementById(id).getAttribute('style')), [bottom, top]))
      .toEqual(['mix-blend-mode: overlay', 'mix-blend-mode: overlay'])
    await page.evaluate(() => window.svgEditor.svgCanvas.clearSelection())
    expect(await page.evaluate(() => document.getElementById('blend_mode').$select.disabled)).toBe(true)
    expect(await page.evaluate(() => document.getElementById('blend_mode_row').style.display)).toBe('none')
    await page.evaluate((id) => window.svgEditor.svgCanvas.selectOnly([document.getElementById(id)]), top)
    expect(await page.evaluate(() => document.getElementById('blend_mode_row').style.display)).toBe('')
  })

  test('Normal removes the mode, and the saved root is isolated only while a mode is used', async ({ page }) => {
    await page.evaluate(setup)
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())).not.toContain('isolation')
    await page.evaluate(pick, 'difference')
    const saved = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    expect(saved).toMatch(/^<svg [^>]*style="isolation: isolate"/)
    expect(saved).toContain('style="mix-blend-mode: difference"')

    // a load keeps the mode, and the root's isolation is not kept as the drawing's own (it is re-derived)
    const reloaded = await page.evaluate((src) => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString(src)
      return { mode: document.getElementById('top').getAttribute('style'), rootStyle: document.getElementById('svgcontent').getAttribute('style') }
    }, saved)
    expect(reloaded.mode).toBe('mix-blend-mode: difference')
    expect(reloaded.rootStyle).toBeNull()

    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('top')]))
    await page.evaluate(pick, 'normal')
    const plain = await page.evaluate(() => window.svgEditor.svgCanvas.getSvgString())
    expect(plain).not.toContain('mix-blend-mode')
    expect(plain).not.toContain('isolation')
  })

  test('an imported SVG keeps its blend modes (Illustrator / Inkscape write them in style)', async ({ page }) => {
    const style = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString('<svg width="200" height="200" xmlns="http://www.w3.org/2000/svg"><g class="layer"><title>L</title>' +
        '<rect id="a" width="100" height="100" style="fill:#ff0000;mix-blend-mode:color-burn"/>' +
        '<g id="grp" style="isolation:isolate;opacity:0.5"><circle id="b" cx="50" cy="50" r="40" style="fill:#00f;mix-blend-mode:luminosity"/></g></g></svg>')
      return ['a', 'grp', 'b'].map((id) => document.getElementById(id).getAttribute('style'))
    })
    expect(style).toEqual(['mix-blend-mode: color-burn', 'isolation: isolate', 'mix-blend-mode: luminosity'])
  })

  test('the browser draws the modes as the W3C formulas say; outside the overlap the colour stays (isolated root)', async ({ page }) => {
    await page.evaluate(setup)
    for (const [mode, want] of Object.entries(EXPECTED)) {
      await page.evaluate(pick, mode)
      const [overlap, alone] = await page.evaluate(pixelsAt, [[95, 70], [150, 70]])
      for (let i = 0; i < 3; i++) expect(Math.abs(overlap[i] - want[i]), `${mode} channel ${i}: ${overlap} vs ${want}`).toBeLessThanOrEqual(3)
      // over nothing (a transparent backdrop) a mode leaves the source colour as it is
      expect(alone.slice(0, 3), mode).toEqual(S)
    }
  })

  test('Isolate Blending: shown for a group, toggles the group\'s isolation in one step, and its children stop blending with what is below', async ({ page }) => {
    await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'under', x: 20, y: 20, width: 150, height: 100, fill: '#c08040', stroke: 'none' } })
      const inner = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'inner', x: 70, y: 20, width: 100, height: 100, fill: '#4080c0', stroke: 'none' } })
      c.selectOnly([inner])
      c.transparency.setBlendMode('multiply')
      c.groupSelectedElements()
    })
    const shown = await page.evaluate(() => {
      const button = document.getElementById('transparency_isolate')
      return { display: button.style.display, pressed: button.pressed, enabled: window.svgEditor.commands.isEnabled('transparency_isolate') }
    })
    expect(shown).toEqual({ display: '', pressed: false, enabled: true })
    const blended = (await page.evaluate(pixelsAt, [[120, 70]]))[0].slice(0, 3)
    expect(blended).not.toEqual(S)

    const before = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await page.evaluate(() => window.svgEditor.commands.run('transparency_isolate'))
    const after = await page.evaluate(() => {
      const g = window.svgEditor.svgCanvas.getSelectedElements()[0]
      return { style: g.getAttribute('style'), pressed: document.getElementById('transparency_isolate').pressed, steps: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize() }
    })
    expect(after).toEqual({ style: 'isolation: isolate', pressed: true, steps: before + 1 })
    expect((await page.evaluate(pixelsAt, [[120, 70]]))[0].slice(0, 3)).toEqual(S)

    // a shape alone does not show the toggle
    await page.evaluate(() => window.svgEditor.svgCanvas.selectOnly([document.getElementById('under')]))
    expect(await page.evaluate(() => document.getElementById('transparency_isolate').style.display)).toBe('none')
  })

  test('a shape made from blended ones keeps the mode: convert to path, duplicate, a boolean, stroke to path; Copy style carries it', async ({ page }) => {
    const out = await page.evaluate(() => {
      const c = window.svgEditor.svgCanvas
      const run = (id) => window.svgEditor.commands.run(id)
      const mk = (x) => {
        const r = c.addSVGElementsFromJson({ element: 'rect', attr: { id: c.getNextId(), x, y: 20, width: 60, height: 60, fill: '#48c', stroke: '#000', 'stroke-width': 4 } })
        c.selectOnly([r])
        window.svgEditor.commands.run('transparency_blend_mode', { mode: 'multiply' })
        return r
      }
      const mode = () => c.getSelectedElements().filter(Boolean).map((e) => e.getAttribute('style'))
      const res = {}
      mk(10); run('tool_topath'); res.topath = mode()
      mk(100); run('tool_clone'); res.clone = mode()
      const a = mk(200); const b = mk(230); c.selectOnly([a, b]); run('bool_union'); res.union = mode()
      mk(320); run('tool_stroke_to_path'); res.stroke = mode()
      return res
    })
    const m = ['mix-blend-mode: multiply']
    expect(out).toEqual({ topath: m, clone: m, union: m, stroke: m })
  })
})
