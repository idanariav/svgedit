/**
 * @file ext-shape-builder.ts
 *
 * Interactive shape builder (Illustrator-style paint-to-merge), the UI/mode
 * for `@svgedit/svgcanvas/core/shape-builder.js`.
 *
 * `tool_shape_builder` (Combine section, 2+ selection) enters the
 * `shapebuilder` mode: the selection is decomposed into the faces of its planar map (open paths cut, lines can enclose
 * a region nothing fills), outlined in the `#shapeBuilderOverlay` overlay. Hovering highlights the
 * region under the cursor; click or drag across regions and release to
 * **merge** them into one shape (carved out of the sources), or hold **Alt**
 * to delete them. The options bar sets how a drag picks (freeform, or the straight line from where it began),
 * whether a filled open path bounds a region, and gap detection (a dangling line end closes onto an edge within the gap). Each gesture is one undo step and the session continues
 * with the resulting shapes; press Escape, switch tool, or click **Done** on
 * the `#shape_builder_hint` bar (`toolHint.ts`) to leave — that same bar shows the usage
 * instructions and a live picked-region count so the click/drag/Alt
 * distinctions aren't only discoverable via the toolbar tooltip. The mode
 * also exits when fewer than 2 shapes remain or an outside change (e.g.
 * undo) invalidates the session.
 *
 * @license Apache-2.0
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { createToolHint } from '../../toolHint.ts'
import type { BuilderOptions, BuilderRegion } from '@svgedit/svgcanvas/core/shape-builder.ts'
import type { ToolContext } from '@svgedit/svgcanvas/core/tool-registry.ts'

/* globals seAlert */

const name = 'shape-builder'

const PREF_STRAIGHT = 'shape_builder_straight'
const PREF_GAP = 'shape_builder_gap'
const PREF_GAP_LENGTH = 'shape_builder_gap_length'
const PREF_CLOSE_OPEN = 'shape_builder_close_open'
const GAP_DEFAULT = 3
const GAP_MAX = 72

const HOVER_FILL = 'rgba(41, 98, 255, 0.22)'
const PICK_FILL = 'rgba(41, 98, 255, 0.55)'
const STROKE = '#2962FF'
/** A region's outline: dashed while idle, solid under the pointer, solid and heavier once picked. */
const OUTLINE = { idle: ['1.25', '4 3'], hover: ['2', 'none'], picked: ['2.75', 'none'] } as const

export default defineFeature({
  name,
  async init (svgEditor) {
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const { svgCanvas } = svgEditor
    const { $id, $req, NS, assignAttributes } = svgCanvas
    const svgdoc = $req('svgcanvas').ownerDocument
    const svgroot = svgCanvas.getSvgRoot()

    let active = false
    let busy = false // our own apply is mutating the document
    // What our last apply produced. The change is announced when the gesture's transaction ends, after `pointerUp` has
    // returned: an announcement of nothing but these (and their layer) is ours; anything else (undo, a panel edit) is not.
    let own: Set<Element> | null = null
    let regionPaths = new Map<number, SVGPathElement>() // overlay <path> per region index
    let sessionElems: Element[] = [] // what the session was begun from (an option change begins it again)
    let lineStart: { x: number, y: number } | null = null // straight-line selection: where the drag began
    let lineEl: SVGLineElement | null = null
    let picked = new Set<number>()
    let started = false
    const hint = createToolHint(svgEditor, 'shape_builder_hint')
    const tr = (key: string, opts?: Record<string, unknown>) => svgEditor.i18next.t(`${name}:${key}`, opts)
    const flag = (key: string, fallback: boolean): boolean => {
      const v = svgEditor.configObj.pref(key)
      return v === '' || v == null ? fallback : (v === '1' || v === 'true')
    }
    const setFlag = (key: string, on: boolean) => svgEditor.configObj.pref(key, on ? '1' : '0', true)
    const gapLength = (): number => {
      const v = parseFloat(svgEditor.configObj.pref(PREF_GAP_LENGTH))
      return Number.isFinite(v) && v > 0 ? Math.min(GAP_MAX, v) : GAP_DEFAULT
    }
    const builderOptions = (): BuilderOptions => ({
      openFilledAsClosed: flag(PREF_CLOSE_OPEN, true),
      gap: flag(PREF_GAP, false) ? gapLength() : 0
    })

    // Overlay: a zoom-scaled group inside an svg aligned with #svgcontent.
    const overlay = svgdoc.createElementNS(NS.SVG, 'svg')
    assignAttributes(overlay, {
      id: 'shapeBuilderOverlay',
      overflow: 'visible',
      display: 'none',
      style: 'pointer-events: none;'
    })
    const scaleGroup = svgdoc.createElementNS(NS.SVG, 'g')
    overlay.append(scaleGroup)
    const smartGuides = $id('smartGuides')
    if (smartGuides) smartGuides.before(overlay)
    else svgroot.append(overlay)

    const syncOverlay = () => {
      const content = svgCanvas.getSvgContent()
      for (const attr of ['x', 'y', 'width', 'height']) {
        const v = content.getAttribute(attr)
        if (v !== null) overlay.setAttribute(attr, v)
      }
      scaleGroup.setAttribute('transform', `scale(${svgCanvas.getZoom()})`)
    }

    // On-canvas hint: usage instructions + a live picked-region count + an
    // explicit "Done" exit, so the mode's flexibility (single click vs. drag
    // vs. Alt) and how to leave it aren't only discoverable via a tooltip.
    const updateHintCount = (n: number) => {
      hint.show(svgEditor.i18next.t(`${name}:hint`), n > 0 ? svgEditor.i18next.t(`${name}:picked`, { count: n }) : '')
    }

    const renderRegions = (descs: BuilderRegion[]) => {
      regionPaths = new Map()
      const frag = svgdoc.createDocumentFragment()
      for (const { d, index } of descs) {
        const p = svgdoc.createElementNS(NS.SVG, 'path')
        assignAttributes(p, {
          d,
          fill: 'transparent',
          stroke: STROKE,
          'stroke-width': OUTLINE.idle[0],
          'stroke-dasharray': OUTLINE.idle[1],
          'vector-effect': 'non-scaling-stroke'
        })
        frag.append(p)
        regionPaths.set(index, p)
      }
      scaleGroup.replaceChildren(frag)
      syncOverlay()
      overlay.style.display = 'block'
      updateHintCount(0)
    }

    const paintStates = (hoverIndex: number) => {
      regionPaths.forEach((p, i) => {
        const state = picked.has(i) ? 'picked' : i === hoverIndex ? 'hover' : 'idle'
        p.setAttribute('fill', state === 'picked' ? PICK_FILL : state === 'hover' ? HOVER_FILL : 'transparent')
        p.setAttribute('stroke-width', OUTLINE[state][0])
        p.setAttribute('stroke-dasharray', OUTLINE[state][1])
      })
      // a picked or hovered region's outline is drawn over its neighbours' shared edges
      for (const i of [hoverIndex, ...picked]) regionPaths.get(i)?.parentNode?.append(regionPaths.get(i)!)
      updateHintCount(picked.size)
    }

    /** Client coords → content units (CLAUDE.md coordinate contract). */
    const contentPoint = (evt: { clientX: number; clientY: number; }) => {
      const rootRect = svgroot.getBoundingClientRect()
      const content = svgCanvas.getSvgContent()
      const zoom = svgCanvas.getZoom()
      return {
        x: (evt.clientX - rootRect.left - Number(content.getAttribute('x'))) / zoom,
        y: (evt.clientY - rootRect.top - Number(content.getAttribute('y'))) / zoom
      }
    }

    const onHover = (evt: { clientX: number; clientY: number; }) => {
      if (!active || started) return
      const { x, y } = contentPoint(evt)
      paintStates(svgCanvas.shapeBuilder.hitTest(x, y))
    }

    const teardown = () => {
      if (!active) return
      active = false
      started = false
      picked = new Set()
      regionPaths = new Map()
      lineStart = null
      lineEl = null
      sessionElems = []
      scaleGroup.replaceChildren()
      overlay.style.display = 'none'
      hint.hide()
      svgCanvas.shapeBuilder.end()
    }

    /** (Re)start the session from the given elements; exits (saying why) when impossible. */
    const startSession = (elems: Element[]) => {
      const begun = svgCanvas.shapeBuilder.begin(elems, builderOptions())
      if ('failure' in begun) {
        teardown()
        if (svgCanvas.getMode() === 'shapebuilder') svgCanvas.setMode('select')
        if (elems?.length) svgCanvas.selectOnly(elems.filter((el: Element) => el.parentNode), true)
        if (begun.failure !== 'select') seAlert(svgEditor.i18next.t(`notification.pathfinder_${begun.failure.replace('-', '_')}`))
        return false
      }
      active = true
      sessionElems = elems
      picked = new Set()
      renderRegions(begun.regions)
      return true
    }
    const enter = () => {
      const elems = svgCanvas.getSelectedElements().filter(Boolean)
      if (elems.length < 2) return
      svgCanvas.clearSelection()
      svgCanvas.setMode('shapebuilder')
      if (!startSession(elems)) return
      svgEditor.leftPanel?.updateLeftPanel?.('tool_select') // unpress draw tools
    }

    /** The straight-line pick's preview: a dashed line from where the drag began to the pointer. */
    const drawLine = (ctx: ToolContext, from: { x: number, y: number }, to: { rawX: number, rawY: number }) => {
      if (!lineEl) {
        lineEl = svgdoc.createElementNS(NS.SVG, 'line') as SVGLineElement
        assignAttributes(lineEl, { stroke: STROKE, 'stroke-width': '1.5', 'stroke-dasharray': '5 4', 'vector-effect': 'non-scaling-stroke' })
        ctx.addOverlay(lineEl, 'drawing')
      }
      assignAttributes(lineEl, { x1: from.x, y1: from.y, x2: to.rawX, y2: to.rawY })
    }
    const removeLine = (ctx: ToolContext) => {
      if (lineEl) ctx.clearOverlays()
      lineEl = null
    }

    // Each pick gesture (click, or drag across regions) is one transaction: merging or
    // deleting the picked regions is a single undo step, and the session carries on
    // with the resulting shapes.
    svgCanvas.registerTool({
      id: 'shapebuilder',
      undoLabel: 'Shape builder',

      // Leaving the mode by any route (Escape, tool switch, our own exits) tears the session down.
      deactivate () { teardown() },
      cancel (ctx) { started = false; picked = new Set(); removeLine(ctx); if (active) paintStates(-1) },

      pointerDown (ctx, ev) {
        if (!active) return false
        started = true
        picked = new Set()
        lineStart = { x: ev.rawX, y: ev.rawY }
        const hit = svgCanvas.shapeBuilder.hitTest(ev.rawX, ev.rawY)
        if (hit >= 0) picked.add(hit)
        paintStates(-1)
      },
      pointerMove (ctx, ev) {
        if (!started) return
        if (flag(PREF_STRAIGHT, false) && lineStart) {
          // the regions the straight line from where the drag began to the pointer crosses
          picked = new Set(svgCanvas.shapeBuilder.hitAlong(lineStart.x, lineStart.y, ev.rawX, ev.rawY))
          drawLine(ctx, lineStart, ev)
          paintStates(-1)
          return
        }
        const hit = svgCanvas.shapeBuilder.hitTest(ev.rawX, ev.rawY)
        if (hit >= 0 && !picked.has(hit)) {
          picked.add(hit)
          paintStates(-1)
        }
      },
      pointerUp (ctx, ev) {
        if (!started) return
        started = false
        removeLine(ctx)
        const indices = [...picked]
        picked = new Set()
        if (!indices.length) {
          paintStates(-1)
          return
        }
        busy = true
        let result
        try {
          result = svgCanvas.shapeBuilder.apply(indices, ev.mods.alt ? 'delete' : 'merge')
        } finally {
          busy = false
        }
        if (!result) return
        const alive = result.filter((el) => el.parentNode)
        own = new Set(alive)
        if (alive.length >= 2) {
          busy = true
          try {
            startSession(alive)
          } finally {
            busy = false
          }
        } else {
          teardown()
          svgCanvas.setMode('select')
          if (alive.length) svgCanvas.selectOnly(alive, true)
        }
      },
      options: () => [
        { id: 'straight', type: 'checkbox', label: tr('straight'), title: tr('straightTitle'), value: flag(PREF_STRAIGHT, false), rank: 8 },
        { id: 'closeOpen', type: 'checkbox', label: tr('closeOpen'), title: tr('closeOpenTitle'), value: flag(PREF_CLOSE_OPEN, true), detail: true },
        { id: 'gap', type: 'checkbox', label: tr('gap'), title: tr('gapTitle'), value: flag(PREF_GAP, false), rank: 6 },
        { id: 'gapLength', type: 'number', label: tr('gapLength'), title: tr('gapLengthTitle'), value: gapLength(), min: 1, max: GAP_MAX, step: 1, hidden: !flag(PREF_GAP, false), rank: 5 }
      ],
      setOption: (id, value) => {
        if (id === 'straight') setFlag(PREF_STRAIGHT, Boolean(value))
        else if (id === 'closeOpen') setFlag(PREF_CLOSE_OPEN, Boolean(value))
        else if (id === 'gap') setFlag(PREF_GAP, Boolean(value))
        else if (id === 'gapLength') {
          const n = Number(value)
          if (!Number.isFinite(n) || n < 1) return
          svgEditor.configObj.pref(PREF_GAP_LENGTH, Math.min(GAP_MAX, n), true)
        } else return
        // the regions depend on how open paths and gaps are read: begin again from the same shapes
        if (id !== 'straight' && active) {
          const alive = sessionElems.filter((el) => el.parentNode)
          busy = true
          try { startSession(alive) } finally { busy = false }
        }
      }
    })

    svgCanvas.bind('zoomChanged', (_win: Window) => {
      if (active) syncOverlay()
    })

    svgCanvas.bind('elementChanged', (_win: Window, payload?: { elems?: Element[] }) => {
      // An outside mutation (undo/redo, panel edit) invalidates the
      // precomputed regions — bail out rather than act on stale geometry.
      const elems = payload?.elems ?? []
      if (own && elems.length && elems.every((el) => own?.has(el) || svgCanvas.isLayer(el))) {
        own = null
        return
      }
      own = null
      if (active && !busy) {
        teardown()
        if (svgCanvas.getMode() === 'shapebuilder') svgCanvas.setMode('select')
      }
    })

    svgCanvas.bind('canvasUpdated', (_win: Window) => {
      if (active) syncOverlay()
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      callback () {
        const combine = $id('tool_clip_set')?.parentElement
        if (!combine) return
        const btn = document.createElement('se-button')
        btn.id = 'tool_shape_builder'
        btn.setAttribute('command', 'tool_shape_builder')
        btn.setAttribute('size', 'small')
        btn.setAttribute('title', svgEditor.i18next.t(`${name}:title`))
        btn.setAttribute('src', 'shape_builder.svg')
        combine.append(btn)
        svgEditor.commands.register({
          id: 'tool_shape_builder',
          label: `${name}:title`,
          group: 'Tools',
          pd: true,
          enabled: () => svgCanvas.getSelectedElements().filter(Boolean).length >= 2 ? true : 'Select two or more shapes',
          run: enter
        })
        svgEditor.workarea?.addEventListener('mousemove', onHover)
      }
    }
  }
})
