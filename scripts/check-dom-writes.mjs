#!/usr/bin/env node
// A ratchet on the live-DOM writes of the canvas engine and the extensions (R1 step e: the document model is the source of
// truth, the DOM is a view the renderer writes). It counts calls that change the tree or its attributes
// (`setAttribute`, `removeAttribute`, `append`, `appendChild`, `insertBefore`, `.remove()`, `replaceChildren`, …) per file
// under packages/svgcanvas/core and src/editor/extensions (comments excluded) and compares them with
// scripts/dom-writes-baseline.json. A file may write less than its baseline, never more, and a file with no entry may not
// write at all: new code states changes on the model (`snapshotHistory.edit`, `insertElementFromJson`, the `{ create }`
// result of a registered tool) instead. `--update` rewrites the baseline after a port brought a count down.

import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const rootDir = process.cwd()
const BASELINE = join(rootDir, 'scripts', 'dom-writes-baseline.json')
const ROOTS = [join(rootDir, 'packages', 'svgcanvas', 'core'), join(rootDir, 'src', 'editor', 'extensions')]
// The renderer and the model's own seams are the places allowed to write, and the scratch bake, which only writes into an
// ephemeral group that is never part of the drawing
// and the interaction sheet, which writes only its own <style> and the svg root's scope attribute, never the drawing (R11),
// and the object highlight, the mask view and the mask edit's hit proxies, which write only their own overlay <svg> beside
// the drawing and detached copies, and the text-on-path start handle (an overlay in the selection layer), the key object's mark and the marquee band's
// view (both on the selection layer's boxes), and the smart-guides overlay
const EXEMPT = new Set(['packages/svgcanvas/core/model-render.ts', 'packages/svgcanvas/core/snapshot-history.ts', 'packages/svgcanvas/core/scratch-bake.ts',
  'packages/svgcanvas/core/interaction-style.ts', 'packages/svgcanvas/core/object-highlight.ts', 'packages/svgcanvas/core/mask-view.ts',
  'packages/svgcanvas/core/mask-edit.ts', 'packages/svgcanvas/core/text-path-handle.ts',
  // the crop box of Crop Image is its own overlay <svg> beside the drawing
  'packages/svgcanvas/core/crop-box-view.ts',
  // the paint preview writes only its own <defs> on the svg root, outside the drawing
  'packages/svgcanvas/core/paint-preview.ts',
  // a preview's stand-ins write only their own ephemeral copies beside the elements they stand for (and `cloneDrawn` takes
  // them out of a detached clone)
  'packages/svgcanvas/core/preview-stand-in.ts',
  // the projected outline of a shape being drawn on a perspective plane: tool overlay and preview only
  'packages/svgcanvas/core/perspective-preview.ts',
  // the gridlines are its own overlay <svg> beside the drawing, the plane switcher is editor chrome; the drawing is
  // written through the model
  'src/editor/extensions/ext-perspective/ext-perspective.ts',
  'packages/svgcanvas/core/key-object.ts', 'packages/svgcanvas/core/marquee-view.ts', 'src/editor/extensions/ext-smart-guides/guideOverlay.ts',
  // the arrowheads of a width stroke are built from paper.js scratch paths: its removals never touch the drawing
  'packages/svgcanvas/core/width-heads.ts',
  // these rewrite only content on its way in (a load, an import), before the history has it
  'packages/svgcanvas/core/page-frame.ts', 'packages/svgcanvas/core/transform-origin.ts', 'packages/svgcanvas/core/text-space.ts',
  'packages/svgcanvas/core/percent-opacity.ts',
  // the fonts of an export go into its copy of the drawing
  'packages/svgcanvas/core/font-use.ts'])
const WRITE = /\.(?:setAttribute|setAttributeNS|removeAttribute|removeAttributeNS|append|appendChild|prepend|insertBefore|insertAdjacentElement|removeChild|replaceChild|replaceWith|replaceChildren|before|after)\s*\(|\.remove\s*\(\s*\)/g

/** Count the DOM-writing calls in a source text, comments excluded. */
export const countWrites = (source) => {
  let count = 0
  let inBlock = false
  for (const raw of source.split('\n')) {
    let line = raw
    if (inBlock) {
      const end = line.indexOf('*/')
      if (end < 0) continue
      line = line.slice(end + 2)
      inBlock = false
    }
    line = line.replace(/\/\*.*?\*\//g, '')
    const open = line.indexOf('/*')
    if (open >= 0) { line = line.slice(0, open); inBlock = true }
    line = line.replace(/\/\/.*$/, '')
    count += (line.match(WRITE) ?? []).length
  }
  return count
}

const files = (dir) => readdirSync(dir).flatMap((name) => {
  const full = join(dir, name)
  if (statSync(full).isDirectory()) return files(full)
  return /\.(ts|js)$/.test(name) && !/\.d\.ts$/.test(name) ? [full] : []
})

const scan = () => {
  const out = {}
  for (const root of ROOTS) {
    for (const file of files(root)) {
      const rel = relative(rootDir, file).split(sep).join('/')
      if (EXEMPT.has(rel)) continue
      const n = countWrites(readFileSync(file, 'utf8'))
      if (n) out[rel] = n
    }
  }
  return out
}

if (process.argv[1]?.endsWith('check-dom-writes.mjs')) {
  const now = scan()
  if (process.argv.includes('--update')) {
    writeFileSync(BASELINE, JSON.stringify(Object.fromEntries(Object.entries(now).sort()), null, 2) + '\n')
    console.log(`dom-writes baseline: ${Object.keys(now).length} files, ${Object.values(now).reduce((a, b) => a + b, 0)} writes`)
  } else {
    const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {}
    const bad = Object.entries(now).filter(([f, n]) => n > (base[f] ?? 0)).map(([f, n]) => `${f}: ${n} DOM writes, baseline ${base[f] ?? 0}`)
    if (bad.length) {
      console.error('check-dom-writes: more live-DOM writes than the baseline (state the change on the model instead, see .claude/architecture.md "Writing through the model"):\n  ' + bad.join('\n  '))
      process.exit(1)
    }
    const total = Object.values(now).reduce((a, b) => a + b, 0)
    console.log(`check-dom-writes: ${total} writes in ${Object.keys(now).length} files, none over its baseline`)
  }
}
