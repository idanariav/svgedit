#!/usr/bin/env node
// A model edit that reparents objects (`appendIdsTo`, `mergeInto`, `wrapIds`) is a pure tree rewrite: it knows nothing of the
// transforms above the old and new parent, so a writer that calls it bare displaces its objects. `reparentEdit` (core/object-state.ts)
// is the one way to run such an edit: it restates each moved object's transform for its new frame.
//
// Fails on a file under packages/svgcanvas/core that calls one of those edits (comments excluded) without using `reparentEdit`.
//
// Extensions (src/editor/extensions) are checked for the raw-DOM version: `layer.appendChild(x)`, `el.parentNode.append(x)`,
// `getCurrentGroup().insertBefore(...)`, `svgcontent.append(...)`. A drawn object moved that way keeps its own transform in a new
// frame and is displaced under a transformed group or layer; it has to go through a canvas command or `keepingPlace`. A file that
// only *inserts new* objects (or touches UI) is listed in EXTENSION_ALLOWLIST with the reason.
// Same grep-based convention as check-layers.mjs.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = process.cwd()
const coreDir = join(rootDir, 'packages', 'svgcanvas', 'core')

// path (repo-relative, posix) -> documented reason. A new entry needs a reviewed justification here.
export const ALLOWLIST = new Map([
  ['packages/svgcanvas/core/model/edit.ts', 'defines the edits'],
  ['packages/svgcanvas/core/cutter.ts', 'moves pieces into a copy that is a sibling in the same frame; nothing changes frame']
])

// path (repo-relative, posix) -> documented reason. A new entry needs a reviewed justification here.
export const EXTENSION_ALLOWLIST = new Map([
  ['src/editor/extensions/ext-shapes/ext-shapes.ts', 'appends a freshly imported shape (a new object, not a move) to the current layer'],
  ['src/editor/extensions/ext-mirror/ext-mirror.ts', 'appends the new mirror twin beside its source, in the same parent and frame'],
  ['src/editor/extensions/ext-shape-builder/ext-shape-builder.ts', 'reorders its own preview paths inside its overlay; nothing drawn'],
  ['src/editor/extensions/ext-panning/ext-panning.ts', 'inserts a toolbar button']
])

const RAW_DOM_REPARENT = /(?:\blayer|\bparent|\bparentNode|getCurrentGroup\(\)|getCurrentLayer\(\)|getSvgContent\(\)|\bsvgcontent)\)?\??\.(?:insertBefore|appendChild|append|prepend|before|after|replaceWith|replaceChildren)\(/

const REPARENTING_EDIT = /\b(?:appendIdsTo|mergeInto|wrapIds)\s*\(/

/**
 * @param {string} relPath repo-relative posix path
 * @param {string} source file contents
 * @returns {string[]} one message per violation
 */
export function findReparentingViolations (relPath, source) {
  let inBlock = false
  const bare = []
  let routed = false
  source.split('\n').forEach((line, i) => {
    const t = line.trim()
    if (inBlock) { if (t.includes('*/')) inBlock = false; return }
    if (t.startsWith('/*')) { if (!t.includes('*/')) inBlock = true; return }
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('import ')) return
    if (/\breparentEdit\s*\(/.test(line)) routed = true
    if (REPARENTING_EDIT.test(line)) bare.push(`${relPath}:${i + 1}: ${t}`)
  })
  return routed ? [] : bare
}

/**
 * @param {string} relPath repo-relative posix path
 * @param {string} source file contents
 * @returns {string[]} one message per raw DOM insertion into a drawing parent
 */
export function findRawReparentingViolations (relPath, source) {
  let inBlock = false
  const out = []
  source.split('\n').forEach((line, i) => {
    const t = line.trim()
    if (inBlock) { if (t.includes('*/')) inBlock = false; return }
    if (t.startsWith('/*')) { if (!t.includes('*/')) inBlock = true; return }
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('import ')) return
    if (RAW_DOM_REPARENT.test(line)) out.push(`${relPath}:${i + 1}: ${t}`)
  })
  return out
}

function * walk (dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield * walk(p)
    else if (/\.(ts|js)$/.test(name)) yield p
  }
}

function main () {
  const violations = []
  for (const file of walk(coreDir)) {
    const relPath = relative(rootDir, file).split(sep).join('/')
    if (ALLOWLIST.has(relPath)) continue
    violations.push(...findReparentingViolations(relPath, readFileSync(file, 'utf8')))
  }
  for (const file of walk(join(rootDir, 'src', 'editor', 'extensions'))) {
    const relPath = relative(rootDir, file).split(sep).join('/')
    if (EXTENSION_ALLOWLIST.has(relPath)) continue
    violations.push(...findRawReparentingViolations(relPath, readFileSync(file, 'utf8')))
  }
  if (violations.length > 0) {
    console.error('check-reparenting: a reparenting model edit must run through reparentEdit (core/object-state.ts), and an extension must not insert into a drawing parent with raw DOM calls (use a canvas command or keepingPlace), so objects keep their place. Violations:\n')
    for (const v of violations) console.error(`  ${v}`)
    process.exit(1)
  }
  console.log('check-reparenting: OK')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
