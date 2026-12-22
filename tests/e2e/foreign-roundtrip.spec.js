import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Files written the way other apps write them must look the same after one load and save as before: the browser renders
// the original and the saved text as images, and the two are compared by pixels, size included.
const dir = path.join(process.cwd(), 'tests/e2e/fixtures/foreign')
const fixtures = fs.readdirSync(dir).filter(f => f.endsWith('.svg')).sort()

// Files that do not yet look the same. Each entry is a bug to fix, never a file to accept.
const KNOWN_FAILURES = []

/** Loads and saves `src` in the editor, renders both texts, and reports how they differ. */
const compareRenders = (page, src) => page.evaluate(async (src) => {
  const c = window.svgEditor.svgCanvas
  const ok = c.setSvgString(src)
  const saved = c.getSvgString()
  const load = async (text) => {
    const img = new Image()
    img.src = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml;charset=utf-8' }))
    await img.decode()
    return img
  }
  // a file that gives no size is shown at whatever size its viewer picks: take the viewBox's, as the editor does
  const sized = new DOMParser().parseFromString(src, 'image/svg+xml').documentElement
  if (!sized.hasAttribute('width')) {
    const [, , w, h] = sized.getAttribute('viewBox').split(/[ ,]+/)
    sized.setAttribute('width', w)
    sized.setAttribute('height', h)
  }
  const [before, after] = [await load(new XMLSerializer().serializeToString(sized)), await load(saved)]
  const width = Math.max(before.naturalWidth, after.naturalWidth)
  const height = Math.max(before.naturalHeight, after.naturalHeight)
  const pixels = (img) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0)
    return ctx.getImageData(0, 0, width, height).data
  }
  const a = pixels(before)
  const b = pixels(after)
  let different = 0
  for (let i = 0; i < a.length; i += 4) {
    if ([0, 1, 2, 3].some(k => Math.abs(a[i + k] - b[i + k]) > 24)) different++
  }
  return {
    ok,
    saved,
    different,
    sizeBefore: [before.naturalWidth, before.naturalHeight],
    sizeAfter: [after.naturalWidth, after.naturalHeight]
  }
}, src)

test.describe('foreign files round trip', () => {
  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  for (const file of fixtures) {
    test(`${file} looks the same after one load and save`, async ({ page }) => {
      test.fail(KNOWN_FAILURES.includes(file), 'not kept yet')
      const result = await compareRenders(page, fs.readFileSync(path.join(dir, file), 'utf8'))
      expect(result.ok).toBe(true)
      expect(result.sizeAfter, result.saved).toEqual(result.sizeBefore)
      // a handful of pixels may differ along antialiased edges (shortened numbers)
      expect(result.different, result.saved).toBeLessThan(10)
    })
  }
})

// The page a file describes (core/page-frame.ts): its content is edited on a 0,0 page and shown at the file's size.
test.describe('a file with an offset page shown at its own size', () => {
  const file = fs.readFileSync(path.join(dir, 'origin-and-size.svg'), 'utf8')

  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('is edited from 0,0 and saved and exported at the file\'s size, after a resize and an undo too', async ({ page }) => {
    const result = await page.evaluate(async (src) => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString(src)
      const root = (text) => {
        const el = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement
        return ['width', 'height', 'viewBox'].map(a => el.getAttribute(a))
      }
      const rect = c.getSvgContent().querySelector('rect')
      const box = window.svgEditor.svgCanvas.getStrokedBBox([rect])
      const loaded = root(c.getSvgString())
      const { datauri } = await c.rasterExport('PNG', 1, 'test', { avoidEvent: true })
      const img = new Image()
      img.src = datauri
      await img.decode()
      c.setResolution(200, 100)
      const resized = root(c.getSvgString())
      c.undoMgr.undo()
      const undone = root(c.getSvgString())
      c.clear()
      const cleared = root(c.getSvgString())
      return { res: c.getResolution(), box: [box.x, box.y], loaded, png: [img.width, img.height], resized, undone, cleared }
    }, file)

    expect(result.box[0]).toBeCloseTo(10, 3)
    expect(result.box[1]).toBeCloseTo(10, 3)
    expect(result.loaded).toEqual(['300', '150', '0 0 100 50'])
    expect(result.png).toEqual([300, 150])
    expect(result.resized).toEqual(['600', '300', '0 0 200 100'])
    expect(result.undone).toEqual(['300', '150', '0 0 100 50'])
    expect(result.cleared[2]).toBeNull()
  })

  test('the canvas settings and the export dialog say the size it is shown at', async ({ page }) => {
    await page.evaluate((src) => window.svgEditor.svgCanvas.setSvgString(src), file)
    const note = await page.evaluate(() => {
      const settings = document.querySelector('se-canvas-settings')
      settings.open()
      const el = settings.shadowRoot.querySelector('.output-size')
      const text = el.hidden ? null : el.textContent
      settings.close()
      return text
    })
    expect(note).toBe('Shown at 300 × 150 px')
    await page.evaluate(() => window.svgEditor.commands.run('tool_export'))
    await expect(page.locator('#export_summary')).toHaveText('300 × 150 px')
  })
})

// What a file hides or turns about a point of its own stays so, and stays the editor's to work with.
test.describe('appearance another app wrote', () => {
  const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8')

  test.beforeEach(async ({ page }) => {
    await visitAndApproveStorage(page)
  })

  test('a hidden object stays hidden, and "Show all" brings it back', async ({ page }) => {
    const result = await page.evaluate((src) => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString(src)
      const hidden = () => c.getSvgContent().querySelectorAll('[visibility="hidden"], [visibility="hidden" i]').length
      const before = { hidden: hidden(), has: c.hasHiddenObjects('document') }
      window.svgEditor.commands.run('object_show_all', { scope: 'document' })
      const shown = hidden()
      c.undoMgr.undo()
      return { before, shown, undone: hidden() }
    }, read('visibility.svg'))
    expect(result.before).toEqual({ hidden: 2, has: true })
    expect(result.shown).toBe(0)
    expect(result.undone).toBe(2)
  })

  test('a <switch> is an object of a layer that can be selected and moved', async ({ page }) => {
    const result = await page.evaluate((src) => {
      const c = window.svgEditor.svgCanvas
      c.setSvgString(src)
      const el = c.getSvgContent().querySelector('switch')
      c.selectOnly([el], true)
      const before = c.getStrokedBBox([el])
      c.moveSelectedElements(20, 30)
      const after = c.getStrokedBBox([el])
      return { inLayer: el.parentElement.classList.contains('layer'), by: [after.x - before.x, after.y - before.y] }
    }, read('switch.svg'))
    expect(result).toEqual({ inLayer: true, by: [20, 30] })
  })
})

test('saving changes nothing: not the drawing, not the undo stack, not what is announced', async ({ page }) => {
  await visitAndApproveStorage(page)
  const result = await page.evaluate((src) => {
    const c = window.svgEditor.svgCanvas
    c.setSvgString(src)
    const rect = c.getSvgContent().querySelector('rect')
    c.selectOnly([rect])
    c.setColor('stroke', '#ff0000')
    c.clearSelection()
    // an orphan of the editor's own kind, and a default a save would tidy away
    c.findDefs().insertAdjacentHTML('beforeend', '')
    const orphan = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient')
    orphan.id = 'orphan'
    c.findDefs().append(orphan)
    rect.setAttribute('fill-opacity', '1')
    const live = () => new XMLSerializer().serializeToString(c.getSvgContent())
    const before = { live: live(), undo: c.undoMgr.getUndoStackSize() }
    let announced = 0
    c.bind('documentChanged', () => { announced++ })
    const saved = c.getSvgString()
    return { saved, same: live() === before.live, undo: c.undoMgr.getUndoStackSize() - before.undo, announced }
  }, fs.readFileSync(path.join(dir, 'library.svg'), 'utf8'))
  expect(result).toMatchObject({ same: true, undo: 0, announced: 0 })
  expect(result.saved).not.toContain('orphan')
  // what the file held unused is still there
  expect(result.saved).toContain('id="unused"')
  expect(result.saved).toContain('id="spare"')
})
