import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures.js'
import { visitAndApproveStorage } from './helpers.js'

// Command sweep (VectorCraft: crates/engine/tests/command_sweep.rs): run every
// registry command that isn't interactive against every reference drawing, with
// a representative element of each kind (tag + which `se:` features it carries)
// selected, then with two and with up to four of those selected together (the
// group / align / boolean / join commands only exist for several shapes), and assert that it
//   - throws nothing but a `disabled` CommandError and logs no error,
//   - leaves a structurally healthy drawing (core/drawing-invariants.js),
//   - is one clean undo step: undo restores the exact markup, redo the edited one.
// A run that changes the markup without recording any undo step is reported too
// (except for commands that only toggle persistent editor/view state: VIEW_STATE).
//
// CI runs a deterministic subset (2 kinds per drawing); SWEEP=full runs up to 8.
const FIXTURES = path.resolve('tests/e2e/fixtures/roundtrip')
// Toggle editor/view state that is deliberately not an undo step (and persists across
// loads, which would leak between sweep iterations): layer lock/dim, and the tracing template
// (a meta-action like the lock and the comment mark it builds on).
const VIEW_STATE = new Set(['tool_layerView', 'layer_template', 'layer_outline'])
// Commands that open the browser's file picker, which needs a fresh user gesture (the page's expires within seconds).
const FILE_PICKER = ['tool_save', 'tool_save_as']
// Commands that only restructure (reparent or reorder) and so must leave every drawn object where it was: its on-screen
// rectangle, which is the whole chain of transforms above it, is compared before and after (techdebt: a writer that
// reparents without `keepingPlace` displaces objects).
const STRUCTURE_ONLY = ['tool_group_elements', 'tool_ungroup', 'object_group_columns', 'object_group_rows', 'object_group_overlapping',
  'layer_collect', 'layer_release_to_layers', 'layer_flatten', 'layer_merge_selected', 'layer_reverse', 'layer_up', 'layer_down',
  'object_send_to_current_layer', 'move_to_front', 'move_to_back', 'switch_zorder']
// Every command must also leave the objects it was not given where they were drawn (the bystander check: a writer that moves
// something it does not own, or reparents it into another frame, displaces it; it is what covers the extension commands and tools,
// whose code `check-reparenting` can only grep). Objects the command was given (and their ancestors) and connectors bound to
// them are exempt. A command listed here is not checked, with the reason.
const MOVES_BYSTANDERS = new Set([
  // view only: the drawing does not change, and a text's pixel-snapped rectangle moves a fraction of a unit with the zoom
  'zoom_fit', 'zoom_out', 'zoom_in',
  // the page takes the art: every object moves to its corner, on purpose
  'canvas_fit_content'
])
// Problems the sweep found that are real but not fixed yet (each is in techdebt.md).
// A listed problem is tolerated; one that stops reproducing fails the run so the entry gets deleted.
const KNOWN_ISSUES = []
const MAX_ELEMENTS = process.env.SWEEP === 'full' ? 8 : 2

test.describe.configure({ mode: 'parallel' })

for (const file of fs.readdirSync(FIXTURES).filter((f) => f.endsWith('.svg')).sort()) {
  test(`every command is safe and undoable on ${file}`, async ({ page }) => {
    test.setTimeout(240000)
    const svg = fs.readFileSync(path.join(FIXTURES, file), 'utf8')
    await visitAndApproveStorage(page)
    await page.evaluate(() => {
      window.svgEditor.configObj.pref('uiMode', 'desktop', true)
      document.querySelector('.svg_editor')?.classList.remove('ui-tablet')
    })

    const report = await page.evaluate(async ({ svg, maxElements, viewState, skip, structureOnly, movesBystanders }) => {
      const ed = window.svgEditor
      const c = ed.svgCanvas
      const logged = []
      ed.setLogSink((level, info) => { if (level === 'error') logged.push(`[${current.id}] ${info.message} ${info.data?.message ?? ''}`.trim()) }, 1)
      const problems = []
      const current = { id: null }
      const openedDialog = new Set()
      const ran = new Set()

      // Canonical markup of the drawing's content. Not getSvgString(): serialising purges
      // unused <defs> from the live DOM (svg-exec.js), which would itself break undo. Not
      // innerHTML either: undo re-sets attributes (so their order changes) and the layer
      // being "current" toggles its pointer-events style, neither of which is document state.
      // The root's own attributes are view state too (zoom sets x/y), so only children count.
      // Numbers are compared at the saver's precision (2 decimals): a drawing loaded from a saved file holds rounded
      // numbers, and anything re-derived from it (a connector re-routed on undo) comes out at full precision.
      const snap = () => {
        const clone = c.getSvgContent().cloneNode(true)
        for (const el of [clone, ...clone.querySelectorAll('*')]) {
          if (el === clone) continue
          // Effect filters (data-fx) get their region recomputed from the shape's bbox on every
          // `changed` by the glow / outline extensions: derived numbers, not document state.
          if (el.localName === 'filter' && el.hasAttribute('data-fx')) for (const a of ['x', 'y', 'width', 'height']) el.removeAttribute(a)
          const attrs = [...el.attributes].map((a) => [a.name, a.value]).sort(([a], [b]) => (a < b ? -1 : 1))
          for (const [name] of attrs) el.removeAttribute(name)
          for (const [name, value] of attrs) {
            if (name === 'style') {
              const kept = value.split(';').map((d) => d.trim()).filter((d) => d && !d.startsWith('pointer-events'))
              if (kept.length) el.setAttribute('style', kept.join('; '))
            } else {
              el.setAttribute(name, value.replace(/-?\d+\.\d+/g, (n) => String(Math.round(parseFloat(n) * 100) / 100)))
            }
          }
        }
        // An empty <defs> is what findDefs() leaves behind after undoing the first thing that needed one.
        for (const defs of clone.querySelectorAll('defs')) if (!defs.children.length) defs.remove()
        return clone.innerHTML
      }

      // Every drawn object's on-screen rectangle by id (what a reparenting command must not change), in the drawing's own
      // units: relative to the canvas root and divided by the zoom, so a command that zooms or scrolls does not read as a move.
      const rects = () => {
        const out = new Map()
        const root = document.querySelector('#svgroot').getBoundingClientRect()
        const content = c.getSvgContent()
        const origin = { x: root.left + Number(content.getAttribute('x') || 0), y: root.top + Number(content.getAttribute('y') || 0) }
        const zoom = c.getZoom()
        for (const el of c.getSvgContent().querySelectorAll('g.layer *')) {
          if (!el.id || el.closest('defs') || el.closest('[data-se-ephemeral]') || ['title', 'tspan', 'g'].includes(el.localName)) continue
          const b = el.getBoundingClientRect()
          if (b.width || b.height) out.set(el.id, { x: (b.x - origin.x) / zoom, y: (b.y - origin.y) / zoom, width: b.width / zoom, height: b.height / zoom })
        }
        return out
      }

      const reset = async () => {
        await ed.loadFromString(svg)
        c.setMode('select')
        c.clearSelection()
      }
      const closeDialogs = () => {
        const open = [...document.querySelectorAll('[dialog="open"]')]
        for (const d of open) d.setAttribute('dialog', 'close')
        return open.length > 0
      }
      const pickTargets = () => {
        const seen = new Set()
        const out = []
        for (const el of c.getSvgContent().querySelectorAll('g.layer *')) {
          if (!el.id || ['title', 'defs', 'tspan', 'stop', 'linearGradient', 'radialGradient', 'filter', 'marker', 'clipPath', 'mask', 'symbol', 'pattern', 'style', 'desc', 'metadata'].includes(el.localName)) continue
          if (el.closest('defs')) continue
          // Generated content (blend steps, brush art) belongs to the element that regenerates it: anything done to
          // one of its paths is rewritten with the next change of the keys / spine, by design.
          let generated = false
          for (let up = el.parentElement; up && !generated; up = up.parentElement) generated = up.hasAttribute('se:blend-steps') || up.hasAttribute('se:art-out')
          // a paint layer (core/paint-layers.ts) is likewise rewritten from its base
          if (generated || el.hasAttribute('se:layer')) continue
          // One element per kind: the tag plus which `se:` features it carries (a plain line and a
          // connector-bound line, or two differently-live paths, are different cases).
          const kind = `${el.localName} ${[...el.attributes].map((a) => a.name).filter((n) => n.startsWith('se:')).sort().join(' ')}`
          if (seen.has(kind)) continue
          seen.add(kind)
          out.push(el.id)
          if (out.length >= maxElements) break
        }
        return out
      }

      /**
       * Run every command that is enabled for this selection once, checking health and one clean undo/redo.
       * @param {string} label how to name the selection in a problem report
       * @param {string[]} selectIds ids of the elements to select
       */
      const sweepSelection = async (label, selectIds) => {
        await reset()
        c.selectOnly(selectIds.map((i) => document.getElementById(i)))
        const ids = ed.commands.list()
          .filter((cmd) => cmd.enabled && !cmd.interactive && !viewState.includes(cmd.id) && !skip.includes(cmd.id) && !Object.values(cmd.params ?? {}).some((p) => p.required))
          .map((cmd) => cmd.id)

        for (const id of ids) {
          await reset()
          const els = selectIds.map((i) => document.getElementById(i))
          if (els.some((el) => !el)) continue
          c.selectOnly(els)
          const pre = snap()
          // STRUCTURE_ONLY commands are checked for every object; the others for the bystanders (what they were not given)
          const rectsBefore = structureOnly.includes(id) || !movesBystanders.includes(id) ? rects() : null
          const touched = new Set(els.flatMap((el) => [el, ...el.querySelectorAll('*')]).map((el) => el.id))
          const owners = els.flatMap((el) => { const up = []; for (let p = el.parentElement; p; p = p.parentElement) up.push(p.id); return up })
          // read before the run: a command that takes a text's path away makes the text plain
          const followed = new Map(Array.from(c.getSvgContent().querySelectorAll('text > textPath'), (tp) => [tp.parentElement.id, tp.getAttribute('href')?.slice(1)]))
          const undoBefore = c.undoMgr.getUndoStackSize()
          let outcome = 'ran'
          current.id = id
          try {
            ed.commands.run(id)
          } catch (err) {
            if (err.code === 'disabled') outcome = 'disabled'
            else {
              outcome = 'failed'
              problems.push(`${label}: ${id} threw ${err.code ?? err.name}: ${err.message}`)
            }
          }
          if (closeDialogs()) {
            openedDialog.add(id)
            outcome = 'dialog'
          }
          c.cancelGesture?.()
          if (outcome !== 'ran') continue
          ran.add(id)
          // Every change to the drawing is announced (a step, or `changed` outside one): left unannounced, a host never marks
          // the drawing dirty (core/document-changes.ts). The coalesced check after `changed` runs in a microtask.
          await Promise.resolve()
          if (c.documentChanges.pending()) problems.push(`${label}: ${id} changed the drawing and nothing announced it`)
          c.setMode('select')

          const findings = c.checkDrawing()
          if (findings.length) problems.push(`${label}: ${id} left an unhealthy drawing: ${JSON.stringify(findings)}`)

          if (rectsBefore) {
            const after = rects()
            const strict = structureOnly.includes(id)
            for (const [rid, b] of rectsBefore) {
              if (!strict && (touched.has(rid) || owners.includes(rid))) continue
              const bound = document.getElementById(rid)
              // a part of the live object (blend, art brush) that a selected element belongs to is regenerated with it
              if (!strict && bound) { let live = false; for (let up = bound.parentElement; up && !live; up = up.parentElement) live = (up.hasAttribute('se:blend') || up.hasAttribute('se:art-brush')) && els.some((el) => up.contains(el)); if (live) continue }
              // a connector follows the shapes it is bound to, by design
              const bindings = ['se:bind-start', 'se:bind-end'].map((a) => bound?.getAttribute(a)).concat((bound?.getAttribute('se:connector') ?? '').split(/\s+/))
              if (!strict && bindings.some((b) => b && touched.has(b))) continue
              // and a text on a path follows its path
              if (!strict && touched.has(followed.get(rid))) continue
              const a = after.get(rid)
              if (a && ['x', 'y', 'width', 'height'].some((k) => Math.abs(a[k] - b[k]) > 0.6)) {
                problems.push(`${label}: ${id} ${strict ? 'moved' : 'moved the bystander'} ${rid} on screen (${[b.x, b.y].map(Math.round)} -> ${[a.x, a.y].map(Math.round)})`)
                break
              }
            }
          }

          const post = snap()
          const steps = c.undoMgr.getUndoStackSize() - undoBefore
          if (steps === 0) {
            if (post !== pre) problems.push(`${label}: ${id} changed the drawing without recording an undo step`)
            continue
          }
          // a command is the unit of undo (VectorCraft: one journal entry per command): two steps leave a half-done drawing after one Undo
          if (steps > 1) problems.push(`${label}: ${id} recorded ${steps} undo steps, not one`)
          for (let i = 0; i < steps; i++) c.undoMgr.undo()
          if (snap() !== pre) problems.push(`${label}: ${id} undo did not restore the drawing`)
          for (let i = 0; i < steps; i++) c.undoMgr.redo()
          if (snap() !== post) problems.push(`${label}: ${id} redo did not reproduce the edit`)
          for (let i = 0; i < steps; i++) c.undoMgr.undo()
          if (snap() !== pre) problems.push(`${label}: ${id} second undo did not restore the drawing`)
        }
      }

      await reset()
      const targets = pickTargets()
      for (const target of targets) await sweepSelection(target, [target])
      // Commands that need several shapes (group, align, boolean ops, join, …) only exist for a multi-selection.
      // (A selection never holds a group with one of its own members, so a target nested in another is left out of those.)
      const unnested = targets.filter((t) => !targets.some((o) => o !== t && document.getElementById(o).contains(document.getElementById(t))))
      if (unnested.length > 1) await sweepSelection(`multi(${unnested.slice(0, 2).join('+')})`, unnested.slice(0, 2))
      if (unnested.length > 2) await sweepSelection(`multi(${unnested.slice(0, 4).join('+')})`, unnested.slice(0, 4))
      ed.setLogSink(null)
      return { problems, logged, targets, ran: [...ran], dialogs: [...openedDialog] }
    }, { svg, maxElements: MAX_ELEMENTS, viewState: [...VIEW_STATE], skip: FILE_PICKER, structureOnly: STRUCTURE_ONLY, movesBystanders: [...MOVES_BYSTANDERS] })

    // Known issues are tolerated; one that no longer reproduces must be removed from the list.
    const known = KNOWN_ISSUES.filter((k) => k.file === file)
    const tolerated = new Set()
    const isKnown = (problem) => known.some((k) => k.commands.some((id) => problem.includes(`: ${id} `)) && k.match.test(problem) && tolerated.add(k))
    report.problems = report.problems.filter((p) => !isKnown(p))
    for (const k of known) expect(tolerated.has(k), `known issue no longer reproduces -- delete it from KNOWN_ISSUES: ${k.why}`).toBe(true)

    console.log(`SWEEP ${file}: ${report.targets.length} elements, ${report.ran.length} commands ran, dialogs: ${report.dialogs.join(',')}`)
    if (report.problems.length || report.logged.length) {
      console.log(`SWEEPDETAIL ${file} ${JSON.stringify({ problems: report.problems, logged: [...new Set(report.logged)] })}`)
    }
    expect(report.logged, 'logger errors during the sweep').toEqual([])
    expect(report.problems).toEqual([])
    expect(report.ran.length).toBeGreaterThan(5)
  })
}
