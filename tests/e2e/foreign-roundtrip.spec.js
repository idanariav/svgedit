import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Files written the way other apps write them must look the same after one load and save as before: the browser renders
// the original and the saved text as images, and the two are compared by pixels, size included.
const dir = path.join(process.cwd(), 'tests/e2e/fixtures/foreign')
const fixtures = fs.readdirSync(dir).filter(f => f.endsWith('.svg')).sort()

// Files that do not yet look the same. Each entry is a bug to fix, never a file to accept.
const KNOWN_FAILURES = [
  'figma.svg', 'inkscape.svg', 'origin-and-size.svg', 'output-size.svg', 'root-presentation.svg',
  'root-style.svg', 'switch.svg', 'transform-origin-box.svg', 'transform-origin.svg', 'vector-effect.svg',
  'viewbox-origin.svg', 'visibility.svg'
]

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
