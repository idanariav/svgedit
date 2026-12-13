#!/usr/bin/env node
/**
 * docs-screenshots.mjs — regenerate the user guide's pictures: one screenshot per feature
 * (`docs/user-tutorials/img/<slug>.png`), with the control the feature lives in outlined.
 *
 * Each feature of `src/editor/features.ts` gets a fresh editor, a small staged drawing (`SCENES`), and the same
 * "show me where" Command Search runs, so a picture follows the UI when it changes: rerun after a UI change.
 * Needs a served editor (`npm start`, or the e2e preview on :8000):
 *   node scripts/docs-screenshots.mjs [--url http://localhost:8000/index.html] [slug …]
 */
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { FEATURES } from '../src/editor/features.ts'

const args = process.argv.slice(2)
const urlAt = args.indexOf('--url')
const url = urlAt >= 0 ? args.splice(urlAt, 2)[1] : 'http://localhost:8000/index.html'
const only = new Set(args)
const outDir = fileURLToPath(new URL('../docs/user-tutorials/img/', import.meta.url))

/**
 * Per feature: what to draw and select, run in the page with `c` (svgCanvas), `e` (svgEditor) and the drawing
 * helpers below. A feature without an entry gets the plain demo drawing.
 */
const SCENES = {
  'select-and-move': 'sel(demo().rect)',
  'rectangle-and-square': 'demo(); e.commands.run("tool_rect")',
  'ellipse-and-circle': 'demo(); e.commands.run("tool_ellipse")',
  line: 'add("line", { x1: 160, y1: 380, x2: 480, y2: 300, stroke: "#334155", "stroke-width": 6 }); e.commands.run("tool_line")',
  'path-and-bezier': 'sel(add("path", { d: "M120 360 C 200 160, 360 160, 440 320 S 560 420, 600 220", fill: "none", stroke: "#2563eb", "stroke-width": 6 })); e.commands.run("tool_path")',
  'freehand-pencil': 'add("path", { d: "M140 300 q 30 -60 60 0 t 60 0 t 60 0 t 60 0", fill: "none", stroke: "#db2777", "stroke-width": 6, "stroke-linecap": "round" }); e.commands.run("tool_fhpath")',
  'curvature-tool': 'add("path", { d: "M120 320 C 220 140, 380 140, 480 320", fill: "none", stroke: "#0d9488", "stroke-width": 6 }); e.commands.run("tool_curvature")',
  text: 'sel(demo().text)',
  'star-and-polygon': 'add("polygon", { points: "320,140 350,230 440,230 368,284 395,370 320,318 245,370 272,284 200,230 290,230", fill: "#facc15", stroke: "#a16207", "stroke-width": 4 }); e.commands.run("tool_star")',
  connectors: 'const d = demo(); add("line", { x1: 230, y1: 210, x2: 420, y2: 300, stroke: "#334155", "stroke-width": 4 })',
  alignment: 'sel(demo().rect)',
  'layering-z-order': 'sel(demo().ellipse)',
  grouping: 'const d = demo(); sel(d.rect, d.ellipse)',
  'layers-panel': 'demo()',
  'flip-and-rotate': 'sel(demo().rect)',
  'fill-and-stroke-color': 'sel(demo().ellipse)',
  eyedropper: 'demo(); e.commands.run("tool_eyedropper")',
  gradients: 'sel(demo().rect); e.commands.run("tool_gradient")',
  'stroke-properties': 'sel(add("path", { d: "M140 340 L 300 200 L 460 340", fill: "none", stroke: "#334155", "stroke-width": 12, "stroke-dasharray": "24 12", "stroke-linejoin": "round", "stroke-linecap": "round" }))',
  opacity: 'const d = demo(); d.ellipse.setAttribute("opacity", "0.5"); sel(d.ellipse)',
  'markers-arrowheads': 'sel(add("line", { x1: 160, y1: 360, x2: 480, y2: 220, stroke: "#334155", "stroke-width": 6 }))',
  fonts: 'sel(demo().text)',
  'style-presets': 'sel(demo().rect)',
  'boolean-operations': 'const d = demo(); sel(d.rect, d.ellipse)',
  'clipping-and-masking': 'const d = demo(); sel(d.rect, d.ellipse); e.commands.run("tool_mask_set"); sel(c.getSvgContent().querySelector("[mask]"))',
  'cutter-knife': 'demo(); e.commands.run("tool_cutter")',
  blur: 'sel(demo().ellipse)',
  'drop-shadow': 'sel(demo().rect)',
  'color-shift': 'sel(demo().rect)',
  'wireframe-and-source': 'demo(); e.commands.run("tool_wireframe")',
  frame: 'demo(); e.commands.run("tool_frame")',
  'editing-basics': 'sel(demo().rect)'
}

/** Features that live in the main menu: the picture shows the menu open, with their item outlined. */
const MENU_ITEMS = {
  export: '#tool_export',
  'open-save-import': '#tool_open',
  'theme-toggle': '#tool_editor_prefs'
}

const HELPERS = `
  const c = e.svgCanvas
  const add = (element, attr) => c.addSVGElementsFromJson({ element, curStyles: false, attr: { id: c.getNextId(), ...attr } })
  const sel = (...els) => { c.selectOnly(els); return els[0] }
  const demo = () => {
    const rect = add('rect', { x: 140, y: 140, width: 200, height: 150, rx: 18, fill: '#fb923c', stroke: '#9a3412', 'stroke-width': 4 })
    const ellipse = add('ellipse', { cx: 360, cy: 270, rx: 110, ry: 80, fill: '#60a5fa', stroke: '#1e3a8a', 'stroke-width': 4 })
    const text = add('text', { x: 180, y: 420, 'font-size': 40, 'font-family': 'sans-serif', fill: '#0f172a' })
    text.textContent = 'Hello'
    return { rect, ellipse, text }
  }
`

mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } })
const failures = []
for (const feature of FEATURES) {
  if (only.size && !only.has(feature.slug)) continue
  try {
    await page.goto(url)
    await page.waitForFunction(() => window.svgEditor?.extensionsAdded, null, { timeout: 20000 })
    await page.evaluate(({ helpers, scene }) => {
      const e = window.svgEditor
      // eslint-disable-next-line no-new-func
      new Function('e', helpers + scene)(e)
      e.updateCanvasWatermark() // the watermark shows on an empty drawing; the API calls above do not refresh it
    }, { helpers: HELPERS, scene: SCENES[feature.slug] ?? 'demo()' })
    // show it the way Command Search does, then mark the control for the picture
    await page.evaluate((slug) => {
      const dialog = document.querySelector('se-command-search-dialog')
      dialog._activate(`feature:${slug}`)
      // outline what "show me where" flashed (the control, or the flyout a tool is folded into)
      document.querySelectorAll('.cmd-search-flash').forEach((el) => {
        el.classList.remove('cmd-search-flash')
        el.setAttribute('data-docs-mark', '')
      })
    }, feature.slug)
    const menuItem = MENU_ITEMS[feature.slug]
    if (menuItem) {
      await page.locator('#main_button').click()
      await page.evaluate((sel) => {
        document.querySelectorAll('[data-docs-mark]').forEach((el) => el.removeAttribute('data-docs-mark'))
        document.querySelector(sel).setAttribute('data-docs-mark', '')
      }, menuItem)
    }
    // drawn inside the element, so a control at the window's edge keeps its whole outline
    await page.addStyleTag({ content: '[data-docs-mark] { outline: 3px solid #e11d48 !important; outline-offset: -3px; border-radius: 6px; }' })
    await page.mouse.move(0, 0)
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${outDir}${feature.slug}.png` })
    console.log(`✓ ${feature.slug}`)
  } catch (err) {
    failures.push(feature.slug)
    console.error(`✗ ${feature.slug}: ${err.message.split('\n')[0]}`)
  }
}
await browser.close()
if (failures.length) process.exitCode = 1
