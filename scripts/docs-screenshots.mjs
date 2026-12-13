#!/usr/bin/env node
/**
 * docs-screenshots.mjs — regenerate the user guide's pictures: the step sequence of each page in `docs-sequences.mjs`
 * (`docs/user-tutorials/public/steps/<slug>/`: numbered frames plus `steps.json`, played by the site's `<StepPlayer>`).
 *
 * A sequence drives the real editor step by step, cropped to the same region in every frame and with a drawn cursor
 * (headless Chromium paints none). Rerun after a UI change.
 * Needs a served editor (`npm start`, or the e2e preview on :8000):
 *   node scripts/docs-screenshots.mjs [--url http://localhost:8000/index.html] [slug …]
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { SEQUENCES } from './docs-sequences.mjs'

const args = process.argv.slice(2)
const urlAt = args.indexOf('--url')
const url = urlAt >= 0 ? args.splice(urlAt, 2)[1] : 'http://localhost:8000/index.html'
const only = new Set(args)
const stepsDir = fileURLToPath(new URL('../docs/user-tutorials/public/steps/', import.meta.url))

/** Page code a step's `js()` runs with: `c` (svgCanvas), `add` and `sel`. */
const HELPERS = `
  const c = e.svgCanvas
  const add = (element, attr) => c.addSVGElementsFromJson({ element, curStyles: false, attr: { id: c.getNextId(), ...attr } })
  const sel = (...els) => { c.selectOnly(els, true); return els[0] }
`

const browser = await chromium.launch({ headless: true })
const failures = []

const SEQ_VIEWPORT = { width: 960, height: 680 }
const CURSOR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 18 L7.5 14 L10.5 20.5 L13.5 19 L10.5 12.8 L16.5 12.8 Z" fill="#111827" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>'

/** Show an overlay element in the top layer, above any open menu or dialog (shown again, it moves to the top). */
const ON_TOP = `const onTop = (el) => {
  if (!el.popover) el.popover = 'manual'
  if (el.matches(':popover-open')) el.hidePopover()
  el.showPopover()
}`

/** The toolkit a sequence step gets (see `docs-sequences.mjs`). */
const toolkit = (page) => {
  const toClient = (pt) => page.evaluate(([x, y]) => {
    const root = document.querySelector('#svgroot').getBoundingClientRect()
    const content = document.querySelector('#svgcontent')
    const z = window.svgEditor.svgCanvas.getZoom()
    return [root.left + Number(content.getAttribute('x')) + x * z, root.top + Number(content.getAttribute('y')) + y * z]
  }, pt)
  const cursorAt = ([x, y]) => page.evaluate(({ x, y, svg, onTop }) => {
    let cur = document.getElementById('docs_cursor')
    if (!cur) {
      cur = document.createElement('div')
      cur.id = 'docs_cursor'
      cur.innerHTML = svg
      cur.style.cssText = 'position:fixed;inset:auto;pointer-events:none;width:22px;height:22px;margin:-2px 0 0 -3px;padding:0;border:0;background:none;overflow:visible'
      document.body.append(cur)
    }
    cur.style.left = `${x}px`
    cur.style.top = `${y}px`
    cur.style.display = ''
    // eslint-disable-next-line no-new-func
    new Function('el', `${onTop}; onTop(el)`)(cur)
  }, { x, y, svg: CURSOR_SVG, onTop: ON_TOP })
  let dragging = false
  const press = async (pt, { shift = false } = {}) => {
    const [x, y] = await toClient(pt)
    if (shift) await page.keyboard.down('Shift')
    await page.mouse.move(x, y)
    await page.mouse.down()
    dragging = true
    await cursorAt([x, y])
  }
  const release = async () => {
    await page.mouse.up()
    dragging = false
    await page.keyboard.up('Shift')
  }
  return {
    js: (code) => page.evaluate(({ helpers, code }) => {
      // eslint-disable-next-line no-new-func
      new Function('e', helpers + code)(window.svgEditor)
      window.svgEditor.updateCanvasWatermark()
    }, { helpers: HELPERS, code }),
    cmd: (id) => page.evaluate((id) => window.svgEditor.commands.run(id), id),
    click: (sel, opts) => page.locator(sel).first().click(opts),
    key: (k) => page.keyboard.press(k),
    type: (text) => page.keyboard.type(text, { delay: 20 }),
    /** set a spin input (or any field with a `value`) and announce the change, as typing then leaving it does */
    fill: (sel, value) => page.locator(sel).first().evaluate((el, value) => {
      el.value = value
      // se-select and se-list read the value from the event's detail
      el.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { value } }))
    }, value),
    down: press,
    move: async (pt) => {
      const [x, y] = await toClient(pt)
      await page.mouse.move(x, y, { steps: 12 })
      await cursorAt([x, y])
    },
    /** move through document points (a freehand stroke) */
    trace: async (pts) => {
      for (const pt of pts) {
        const [x, y] = await toClient(pt)
        await page.mouse.move(x, y, { steps: 3 })
        await cursorAt([x, y])
      }
    },
    up: release,
    /** a click (or double click) at a document point */
    clickDoc: async (pt, { shift = false, double = false } = {}) => {
      if (double) {
        const [x, y] = await toClient(pt)
        await page.mouse.dblclick(x, y)
        await cursorAt([x, y])
        return
      }
      await press(pt, { shift })
      await release()
    },
    /** choose a file in a file input */
    files: (sel, path) => page.locator(sel).first().setInputFiles(path),
    /** press on an element (a selection handle, a path point) and keep the button down */
    downOn: async (sel) => {
      const b = await page.locator(sel).first().boundingBox()
      const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
      await page.mouse.move(x, y)
      await page.mouse.down()
      dragging = true
      await cursorAt([x, y])
    },
    /** move the pressed mouse by screen pixels */
    moveBy: async (dx, dy) => {
      const [x, y] = await page.evaluate(() => {
        const cur = document.getElementById('docs_cursor')
        return [parseFloat(cur.style.left), parseFloat(cur.style.top)]
      })
      await page.mouse.move(x + dx, y + dy, { steps: 12 })
      await cursorAt([x + dx, y + dy])
    },
    /** point the drawn cursor at an element (boxed) or a document point; returns the box to keep in the crop */
    point: async (target) => {
      if (typeof target !== 'string') {
        const [x, y] = await toClient(target)
        await cursorAt([x, y])
        return { x, y, width: 1, height: 1 }
      }
      const loc = page.locator(target).first()
      await loc.scrollIntoViewIfNeeded({ timeout: 5000 }).catch((err) => { throw new Error(`cannot point at ${target}: ${err.message.split('\n')[0]}`) })
      const b = await loc.boundingBox()
      await page.evaluate(({ b, onTop }) => {
        const m = document.createElement('div')
        m.className = 'docs_mark'
        m.style.cssText = `position:fixed;inset:auto;margin:0;padding:0;background:none;pointer-events:none;left:${b.x - 3}px;top:${b.y - 3}px;width:${b.width + 6}px;height:${b.height + 6}px;border:3px solid #e11d48;border-radius:7px;box-sizing:border-box`
        document.body.append(m)
        // eslint-disable-next-line no-new-func
        new Function('el', `${onTop}; onTop(el)`)(m)
      }, { b, onTop: ON_TOP })
      await cursorAt([b.x + b.width * 0.6, b.y + b.height * 0.6])
      return b
    },
    clearFrame: async () => {
      // the real mouse rests in an empty corner of the canvas, so no tooltip or hover state shows in the frame
      if (!dragging) {
        const r = await page.locator('#workarea').boundingBox()
        await page.mouse.move(r.x + r.width - 12, r.y + r.height - 12)
      }
      await page.evaluate(() => {
        document.querySelectorAll('.docs_mark').forEach((el) => el.remove())
        const cur = document.getElementById('docs_cursor')
        if (cur?.matches(':popover-open')) cur.hidePopover()
      })
    }
  }
}

/** Run a sequence; with `clip` take its frames, else return the union of its `crop` parts over every frame. */
const runSequence = async (slug, seq, clip) => {
  const page = await browser.newPage({ viewport: SEQ_VIEWPORT, deviceScaleFactor: 2 })
  page.on('dialog', (d) => d.accept('Sketch')) // a native prompt (New Layer's name) gets a name, a confirm a yes
  await page.goto(url)
  await page.waitForFunction(() => window.svgEditor?.extensionsAdded, null, { timeout: 20000 })
  await page.evaluate(() => {
    const e = window.svgEditor
    e.svgCanvas.setResolution(500, 340)
    e.rightPanel.toggleSidePanel(true)
    e.updateCanvas(true)
  })
  const t = toolkit(page)
  const frames = []
  let box = null
  for (const [i, step] of seq.steps.entries()) {
    await t.clearFrame()
    await step.setup?.(t)
    const pointed = step.point ? await t.point(step.point) : null
    await page.waitForTimeout(400)
    if (clip) {
      const file = `${String(i + 1).padStart(2, '0')}.jpg`
      await page.screenshot({ path: `${stepsDir}${slug}/${file}`, clip, type: 'jpeg', quality: 75 })
      frames.push({ src: file, caption: step.caption })
    } else {
      // the crop parts, anything the step lists in `crop` (an open popover) and what it points at
      for (const part of [...seq.crop, ...(step.crop ?? []), pointed]) {
        const r = typeof part === 'string' ? await page.locator(part).first().boundingBox().catch(() => null) : part
        if (!r) continue
        box = box
          ? { x1: Math.min(box.x1, r.x), y1: Math.min(box.y1, r.y), x2: Math.max(box.x2, r.x + r.width), y2: Math.max(box.y2, r.y + r.height) }
          : { x1: r.x, y1: r.y, x2: r.x + r.width, y2: r.y + r.height }
      }
    }
    await step.then?.(t)
  }
  await page.close()
  if (!clip) {
    const pad = 0
    const x = Math.max(0, Math.floor(box.x1 - pad))
    const y = Math.max(0, Math.floor(box.y1 - pad))
    return { x, y, width: Math.min(SEQ_VIEWPORT.width, Math.ceil(box.x2 + pad)) - x, height: Math.min(SEQ_VIEWPORT.height, Math.ceil(box.y2 + pad)) - y }
  }
  return frames
}

for (const [slug, seq] of Object.entries(SEQUENCES)) {
  if (only.size && !only.has(slug)) continue
  try {
    const clip = await runSequence(slug, seq, null)
    rmSync(`${stepsDir}${slug}`, { recursive: true, force: true })
    mkdirSync(`${stepsDir}${slug}`, { recursive: true })
    const frames = await runSequence(slug, seq, clip)
    writeFileSync(`${stepsDir}${slug}/steps.json`, JSON.stringify({ width: clip.width, height: clip.height, frames }, null, 2) + '\n')
    console.log(`✓ ${slug} (${frames.length} steps)`)
  } catch (err) {
    failures.push(slug)
    console.error(`✗ ${slug}: ${err.message.split('\n')[0]}`)
  }
}

await browser.close()
if (failures.length) process.exitCode = 1
