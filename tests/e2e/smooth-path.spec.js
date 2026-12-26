import { test, expect } from './fixtures.js'
import { visitAndApproveStorage, openPanel } from './helpers.js'

// Smooth Path (core/path-simplify.ts, <se-smooth-path-settings>) on what the unit tests cannot reach: a tapered stroke (its
// outline is built by paper.js), and the popover on a group (a tracing) and on a multi-selection, with its anchor count.

/** In the page: a wobbly open path of 61 anchors, offset by `dy`. */
const wobbly = (id, dy = 0, attr = {}) => {
  const c = window.svgEditor.svgCanvas
  const pts = []
  for (let i = 0; i <= 60; i++) pts.push([40 + i * 4, 60 + dy + Math.sin(i * 1.9) * 0.5])
  return c.addSVGElementsFromJson({ element: 'path', attr: { id, d: `M${pts.map((p) => p.join(',')).join(' L')}`, fill: 'none', stroke: '#000000', 'stroke-width': 6, ...attr } })
}

test.describe('Smooth Path', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('a tapered stroke smooths its centerline and stays tapered; one undo step', async ({ page }) => {
    const result = await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      const el = make('taper')
      c.selectOnly([el], true)
      c.applyTaperStroke({ start: 100, end: 0 })
      const centerline = el.getAttribute('se:taper-d')
      const steps = c.undoMgr.getUndoStackSize()
      const stats = c.previewSmoothPath(0.4)
      c.commitSmoothPath()
      return {
        stats,
        steps: c.undoMgr.getUndoStackSize() - steps,
        label: c.undoMgr.getNextUndoCommandText(),
        changed: el.getAttribute('se:taper-d') !== centerline,
        tapered: el.hasAttribute('se:taper-d') && el.getAttribute('stroke') === 'none'
      }
    }, { wobblySrc: wobbly.toString() })
    expect(result.stats.before).toBe(61)
    expect(result.stats.after).toBeLessThan(10)
    expect(result).toMatchObject({ steps: 1, label: 'Smooth path', changed: true, tapered: true })
  })

  test('on a group the Object panel popover smooths every path in it and shows the count', async ({ page }) => {
    await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      make('a', 0)
      make('b', 40)
      c.selectOnly([document.getElementById('a'), document.getElementById('b')], true)
      c.groupSelectedElements()
    }, { wobblySrc: wobbly.toString() })
    await openPanel(page, 'arrange')
    const popover = page.locator('#tool_smooth_path')
    await expect(popover).toBeVisible()
    await popover.locator('button.trigger').click()
    await expect(popover.locator('#smooth_stats')).toHaveText(/^2 paths · Anchors 122 → \d+$/)
    const steps = await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.getUndoStackSize())
    await popover.locator('button.apply').click()
    const after = await page.evaluate(() => ({
      steps: window.svgEditor.svgCanvas.undoMgr.getUndoStackSize(),
      a: document.getElementById('a').getAttribute('d').length,
      b: document.getElementById('b').getAttribute('d').length
    }))
    expect(after.steps).toBe(steps + 1)
    expect(after.a).toBeLessThan(200)
    expect(after.b).toBeLessThan(200)
  })

  test('a multi-selection gets the popover in the Combine row; closing it without Apply changes nothing', async ({ page }) => {
    const before = await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      const a = make('a', 0)
      const r = c.addSVGElementsFromJson({ element: 'rect', attr: { id: 'r', x: 40, y: 200, width: 40, height: 40, fill: '#ff0000' } })
      c.selectOnly([a, r], true)
      return a.getAttribute('d')
    }, { wobblySrc: wobbly.toString() })
    await openPanel(page, 'combine')
    const popover = page.locator('#tool_smooth_path_multi')
    await expect(popover).toBeVisible()
    await popover.locator('button.trigger').click()
    await expect(popover.locator('#smooth_stats')).toHaveText(/^Anchors 61 → \d+$/)
    await page.keyboard.press('Escape')
    await expect(popover.locator('#options-container')).toBeHidden()
    expect(await page.evaluate(() => document.getElementById('a').getAttribute('d'))).toBe(before)
  })

  // A preview is not part of the drawing: whatever runs while the popover is open sees the path as it was.
  const openOnWobbly = async (page) => {
    const before = await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      const el = make('a')
      c.selectOnly([el], true)
      return el.getAttribute('d')
    }, { wobblySrc: wobbly.toString() })
    await openPanel(page, 'arrange')
    const popover = page.locator('#tool_smooth_path')
    await popover.locator('button.trigger').click()
    await expect(popover.locator('#smooth_stats')).toHaveText(/^Anchors 61 → \d+$/)
    return { before, popover }
  }
  const dOf = (page, id = 'a') => page.evaluate((id) => document.getElementById(id)?.getAttribute('d') ?? null, id)

  test('a save while the preview is up leaves it out, and no change is announced', async ({ page }) => {
    await page.evaluate(() => {
      window.changes = 0
      window.svgEditor.svgCanvas.bind('documentChanged', () => { window.changes++ })
    })
    const { popover } = await openOnWobbly(page)
    await page.evaluate(() => { window.changes = 0 })
    await popover.locator('#smooth_strength').evaluate((el) => { el.value = '80'; el.dispatchEvent(new Event('change')) })
    const result = await page.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
      return { changes: window.changes, saved: new DOMParser().parseFromString(window.svgEditor.svgCanvas.getSvgString(), 'image/svg+xml').querySelector('path').getAttribute('d'), paths: window.svgEditor.svgCanvas.getSvgString().match(/<path/g).length }
    })
    expect(result.changes).toBe(0)
    expect(result.saved).not.toMatch(/c/i) // no curve: the path as drawn
    expect(result.paths).toBe(1)
  })

  test('deleting the path while the preview is up, then undo, brings back the path as drawn', async ({ page }) => {
    const { before, popover } = await openOnWobbly(page)
    await page.keyboard.press('Delete')
    await expect.poll(() => dOf(page)).toBe(null)
    // the preview of a deleted path does not stay on screen
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('#svgcontent path').length)).toBe(0)
    await page.keyboard.press('Escape')
    await expect(popover.locator('#options-container')).toBeHidden()
    await page.keyboard.press('ControlOrMeta+z')
    expect(await dOf(page)).toBe(before)
  })

  test('undo while the preview is up is not overwritten when the popover closes or applies', async ({ page }) => {
    for (const finish of ['Escape', 'Apply']) {
      const before = await page.evaluate(({ wobblySrc }) => {
        const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
        const c = window.svgEditor.svgCanvas
        c.clear()
        const el = make('a')
        c.selectOnly([el], true)
        const drawn = el.getAttribute('d')
        c.transact('Reshape', () => el.setAttribute('d', `${drawn} L300,200`))
        return drawn
      }, { wobblySrc: wobbly.toString() })
      await openPanel(page, 'arrange')
      const popover = page.locator('#tool_smooth_path')
      await popover.locator('button.trigger').click()
      await page.keyboard.press('ControlOrMeta+z')
      await expect.poll(() => dOf(page)).toBe(before)
      if (finish === 'Escape') {
        await page.keyboard.press('Escape')
        await expect(popover.locator('#options-container')).toBeHidden()
        expect(await dOf(page)).toBe(before)
      } else {
        await popover.locator('button.apply').click()
        const applied = await dOf(page)
        expect(applied).not.toContain('300 200')
        expect(applied).not.toContain('300,200')
        await page.evaluate(() => window.svgEditor.svgCanvas.undoMgr.undo())
        expect(await dOf(page)).toBe(before)
      }
    }
  })

  test('the preview shows in place of the path, follows a nudge, and Select All takes no copy of it', async ({ page }) => {
    const { before, popover } = await openOnWobbly(page)
    const shown = () => page.evaluate(() => {
      const source = document.getElementById('a')
      const copy = document.querySelector('#svgcontent path[data-se-ephemeral]')
      return { source: getComputedStyle(source).opacity, copy: copy?.getAttribute('d').length, transform: copy?.getAttribute('transform') ?? null, sourceTransform: source.getAttribute('transform') }
    })
    const first = await shown()
    expect(first.source).toBe('0')
    expect(first.copy).toBeLessThan(before.length)
    await page.keyboard.press('ArrowDown')
    await expect.poll(async () => {
      const s = await shown()
      return s.transform === s.sourceTransform
    }).toBe(true)
    await page.keyboard.press('ControlOrMeta+a')
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((el) => el.id))).toEqual(['a'])
    // a marquee over everything, which also dismisses the popover: only the drawn path is taken
    const box = await page.locator('#svgcontent path#a').boundingBox()
    await page.mouse.move(box.x - 20, box.y - 20)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width + 20, box.y + box.height + 40, { steps: 5 })
    await page.mouse.up()
    await expect(popover.locator('#options-container')).toBeHidden()
    expect(await page.evaluate(() => window.svgEditor.svgCanvas.getSelectedElements().filter(Boolean).map((el) => el.id))).toEqual(['a'])
    await expect.poll(async () => (await shown()).source).toBe('1')
    expect(await page.evaluate(() => document.querySelectorAll('#svgcontent path').length)).toBe(1)
  })

  test('duplicating a group while the preview is up copies the drawing, not the preview', async ({ page }) => {
    await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      c.selectOnly([make('a', 0), make('b', 40)], true)
      c.groupSelectedElements()
    }, { wobblySrc: wobbly.toString() })
    await openPanel(page, 'arrange')
    const popover = page.locator('#tool_smooth_path')
    await popover.locator('button.trigger').click()
    await expect(popover.locator('#smooth_stats')).toHaveText(/^2 paths/)
    await page.keyboard.press('ControlOrMeta+d')
    await page.keyboard.press('Escape')
    await expect(popover.locator('#options-container')).toBeHidden()
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('#svgcontent path').length)).toBe(4)
  })

  // two paths in a group (selected), with the popover open on it: each has its stand-in beside it
  const openOnGroup = async (page) => {
    await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      c.selectOnly([make('a', 0), make('b', 40)], true)
      c.groupSelectedElements()
    }, { wobblySrc: wobbly.toString() })
    await openPanel(page, 'arrange')
    const popover = page.locator('#tool_smooth_path')
    await popover.locator('button.trigger').click()
    await expect(popover.locator('#smooth_stats')).toHaveText(/^2 paths/)
    return popover
  }
  // the paths and the preview nodes on the canvas, once the popover is closed
  const leftOnCanvas = async (page, popover) => {
    await page.keyboard.press('Escape')
    await expect(popover.locator('#options-container')).toBeHidden()
    return page.evaluate(() => ({
      paths: document.querySelectorAll('#svgcontent g.layer path').length,
      previews: document.querySelectorAll('#svgcontent g.layer [data-se-ephemeral]').length
    }))
  }

  for (const [how, key, paths] of [['copying', 'c', 4], ['cutting', 'x', 2]]) {
    test(`${how} a group while the preview is up pastes the drawing, not the preview`, async ({ page }) => {
      const popover = await openOnGroup(page)
      await page.keyboard.press(`ControlOrMeta+${key}`)
      await page.keyboard.press('ControlOrMeta+v')
      await expect.poll(() => page.evaluate(() => document.querySelectorAll('#svgcontent g.layer path[id]').length)).toBe(paths)
      expect(await leftOnCanvas(page, popover)).toEqual({ paths, previews: 0 })
    })
  }

  test('a mirrored twin rebuilt while the preview is up takes no copy of it', async ({ page }) => {
    await page.evaluate(({ wobblySrc }) => {
      const make = new Function(`return ${wobblySrc}`)() // eslint-disable-line no-new-func
      const c = window.svgEditor.svgCanvas
      c.selectOnly([make('a', 0), make('b', 40)], true)
      c.groupSelectedElements()
      c.mirrorSelection()
    }, { wobblySrc: wobbly.toString() })
    await openPanel(page, 'arrange')
    const popover = page.locator('#tool_smooth_path')
    await popover.locator('button.trigger').click()
    await expect(popover.locator('#smooth_stats')).toHaveText(/^2 paths/)
    const twinX = () => page.evaluate(() => Math.round(document.querySelector('#svgcontent g.layer > g:last-of-type').getBoundingClientRect().x))
    const before = await twinX()
    await page.keyboard.press('ArrowRight')
    await expect.poll(twinX).not.toBe(before) // the twin followed its source
    expect(await leftOnCanvas(page, popover)).toEqual({ paths: 4, previews: 0 })
  })
})
