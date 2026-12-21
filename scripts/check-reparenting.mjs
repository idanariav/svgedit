#!/usr/bin/env node
// A model edit that reparents objects (`appendIdsTo`, `mergeInto`, `wrapIds`) is a pure tree rewrite: it knows nothing of the
// transforms above the old and new parent, so a writer that calls it bare displaces its objects. `reparentEdit` (core/object-state.ts)
// is the one way to run such an edit: it restates each moved object's transform for its new frame.
//
// Fails on a file under packages/svgcanvas/core that calls one of those edits (comments excluded) without using `reparentEdit`.
//
// Extensions (src/editor/extensions) are checked for the raw-DOM version: `layer.appendChild(x)`, `el.parentNode.append(x)`,
// `getCurrentGroup().insertBefore(...)`, `svgcontent.append(...)`. A drawn object moved that way keeps its own transform in a new
// frame and is displaced under a transformed group or layer; it has to go through a canvas command or `keepingPlace`. A name assigned from
// such a parent (`const host = layer`) counts as one. A file that
// only *inserts new* objects (or touches UI) is listed in EXTENSION_ALLOWLIST with the reason.
// Same grep-based convention as check-layers.mjs. What the grep cannot see (a parent passed through a helper, a field) is covered at run time by
// the command sweep's bystander check (tests/e2e/command-sweep.spec.js).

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

const INSERTERS = '(?:insertBefore|appendChild|append|prepend|before|after|replaceWith|replaceChildren)'
const DRAWING_PARENT = '\\blayer|\\bparent|\\bparentNode|\\bparentElement|getCurrentGroup\\(\\)|getCurrentLayer\\(\\)|getSvgContent\\(\\)|\\bsvgcontent'
const RAW_DOM_REPARENT = new RegExp(`(?:${DRAWING_PARENT})\\)?\\??\\.${INSERTERS}\\(`)
const UI_LOOKUP = /\$id\(|\$qq?\(|document\.|querySelector|shadowRoot|\bthis\./
// `const host = layer`, `const p = el.parentNode as Element`, `let g = canvas.getCurrentGroup() || …`: a name that holds a drawing parent
// is one too, so a move through it is seen (a receiver-name grep alone is dodged by a rename).
const ALIAS_DECL = new RegExp(`\\b(?:const|let)\\s+(\\w+)\\s*(?::[^=]+)?=\\s*[^;]*?(?:${DRAWING_PARENT})(?:\\s+as\\s+[\\w<>.]+)?(?:\\s*(?:\\|\\||\\?\\?)[^;]*)?$`)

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
  const code = []
  source.split('\n').forEach((line, i) => {
    const t = line.trim()
    if (inBlock) { if (t.includes('*/')) inBlock = false; return }
    if (t.startsWith('/*')) { if (!t.includes('*/')) inBlock = true; return }
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('import ')) return
    code.push([i + 1, line, t])
  })
  const aliases = new Set()
  for (const [, line] of code) {
    const m = ALIAS_DECL.exec(line.replace(/\s+\/\/.*$/, ''))
    // a container found through the toolbar / dialog DOM is UI, not a drawing parent
    if (m && !UI_LOOKUP.test(line)) aliases.add(m[1])
  }
  const viaAlias = aliases.size ? new RegExp(`\\b(?:${[...aliases].join('|')})\\)?\\??\\.${INSERTERS}\\(`) : null
  return code.filter(([, line]) => RAW_DOM_REPARENT.test(line) || viaAlias?.test(line)).map(([n, , t]) => `${relPath}:${n}: ${t}`)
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
