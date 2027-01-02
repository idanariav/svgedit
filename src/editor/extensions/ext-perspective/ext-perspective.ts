/**
 * @file ext-perspective.ts
 *
 * The perspective grid's editor: the gridlines over the canvas, the Perspective tool (drag the vanishing points,
 * horizon, origin, extents, height and cell size; drag a shape on a plane to move it within the plane, Alt copies,
 * Shift constrains, arrows nudge), the plane switcher at the canvas corner, and the commands that put existing art
 * on a plane or release it. The model, the maths and drawing on a plane are `core/perspective.ts` and
 * `core/perspective-grid.ts`.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/distort/perspective/tools.rs`
 * and `crates/engine/src/cmd/distortcmds/perspective.rs`, MIT OR Apache-2.0.
 *
 * @license MIT
 */

import { paramsFromCorners } from '@svgedit/svgcanvas/core/distort.ts'
import {
  PLANES, defaultGrid, dragHandle, gridHandles, gridLines, keepShapeMap, slideMap, toPage, toPlane
} from '@svgedit/svgcanvas/core/perspective-grid.ts'
import type { Handle, PerspectiveGrid, Plane, PointMap, Pt } from '@svgedit/svgcanvas/core/perspective-grid.ts'
import { PLANE_ATTR, PLANE_EFFECT } from '@svgedit/svgcanvas/core/perspective.ts'
import { applyMatrix } from '@svgedit/svgcanvas/core/gradient-edit.ts'
import type { ToolContext, ToolEvent } from '@svgedit/svgcanvas'
import { toolSpace, overlayElement as mk } from '../../toolSpace.ts'
import { framedTargets, frameCorners } from '../../framedTarget.ts'
import type { FramedTarget } from '../../framedTarget.ts'
import { clientToDoc } from '../../automation.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'perspective'

const COLORS: Record<Plane, string> = { left: '#3366ff', right: '#ff8c1a', ground: '#2eb84a' }
const GRAB_PX = 10
const EFFECT = [PLANE_EFFECT]

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { NS, assignAttributes } = svgCanvas
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const tr = (key: string) => svgEditor.i18next.t(`${name}:${key}`)
    const persp = () => svgCanvas.perspective
    const space = toolSpace(svgCanvas)
    const framed = framedTargets(svgCanvas, space)
    const config = svgCanvas.getCurConfig()

    // ---- the gridlines, over the canvas whatever the tool ----------------------

    const overlay = document.createElementNS(NS.SVG, 'svg')
    assignAttributes(overlay, { id: 'perspectiveGrid', overflow: 'visible', style: 'pointer-events: none;', 'data-se-ephemeral': '' })
    svgCanvas.getSvgRoot().append(overlay)

    const renderLines = () => {
      const content = svgCanvas.getSvgContent()
      for (const attr of ['x', 'y', 'width', 'height']) overlay.setAttribute(attr, content.getAttribute(attr) ?? '')
      const grid = persp().getGrid()
      if (!grid || !persp().isVisible()) {
        overlay.replaceChildren()
        return
      }
      const zoom = svgCanvas.getZoom()
      const active = persp().getPlane()
      const line = (a: Pt, b: Pt, stroke: string, opacity: number) =>
        mk('line', { x1: a.x * zoom, y1: a.y * zoom, x2: b.x * zoom, y2: b.y * zoom, stroke, 'stroke-width': 1, 'stroke-opacity': opacity })
      const lines = PLANES.flatMap((plane) =>
        gridLines(grid, plane).map(([a, b]) => line(a, b, COLORS[plane], plane === active ? 0.75 : 0.3)))
      // the horizon, across the page and the vanishing points
      const xs = [0, svgCanvas.getResolution().w, grid.vpLeft, ...(grid.kind === 2 ? [grid.vpRight] : [])]
      lines.push(line({ x: Math.min(...xs), y: grid.horizon }, { x: Math.max(...xs), y: grid.horizon }, '#8a8a8a', 0.8))
      overlay.replaceChildren(...lines)
    }

    // ---- the plane switcher -----------------------------------------------------

    const bar = document.createElement('div')
    bar.className = 'persp_bar'
    bar.setAttribute('role', 'toolbar')
    const notice = document.createElement('span')
    notice.className = 'persp_notice'
    notice.setAttribute('role', 'status')
    let noticeTimer = 0
    const say = (text: string) => {
      notice.textContent = text
      window.clearTimeout(noticeTimer)
      noticeTimer = window.setTimeout(() => { notice.textContent = '' }, 4000)
      renderBar()
    }

    const button = (id: string, label: string, title: string, pressed: boolean | null, click: () => void, color?: string) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.dataset.persp = id
      b.textContent = label
      b.title = title
      if (pressed !== null) b.setAttribute('aria-pressed', String(pressed))
      if (color) b.style.setProperty('--persp-plane', color)
      b.addEventListener('click', click)
      return b
    }

    const planeLabel = (plane: Plane | 'none', grid: PerspectiveGrid | null) => {
      if (grid?.kind === 1 && plane === 'left') return tr('plane_front')
      if (grid?.kind === 1 && plane === 'right') return tr('plane_side')
      return tr(`plane_${plane}`)
    }

    const renderBar = () => {
      const grid = persp().getGrid()
      const shown = Boolean(grid) && persp().isVisible()
      bar.hidden = !shown && !notice.textContent
      if (!shown) {
        bar.replaceChildren(notice)
        return
      }
      const active = persp().getPlane()
      bar.replaceChildren(
        ...([...PLANES, 'none'] as const).map((p) => button(p, planeLabel(p, grid), tr('planeTitle'), active === p,
          () => persp().setPlane(p), p === 'none' ? undefined : COLORS[p])),
        button('snap', tr('snap'), tr('snapTitle'), Boolean(config.gridSnapping), () => {
          config.gridSnapping = !config.gridSnapping
          svgEditor.configObj.pref('grid_snapping', config.gridSnapping)
          renderBar()
        }),
        button('hide', '✕', tr('hide'), null, () => persp().setVisible(false)),
        notice
      )
    }

    // ---- objects on planes --------------------------------------------------------

    /** The element on a plane that `el` is or belongs to, null when none. */
    const attachedAt = (el: Element | null): Element | null => {
      const content = svgCanvas.getSvgContent()
      for (let n = el; n && n !== content && content.contains(n); n = n.parentElement) {
        if (n.hasAttribute(PLANE_ATTR)) return n
      }
      return null
    }
    const selected = () => svgCanvas.getSelectedElements().filter(Boolean) as Element[]
    const planeOf = (el: Element) => el.getAttribute(PLANE_ATTR) as Plane

    /** The shape's (or group's) corners as shown, in document units. */
    const shownCorners = (t: FramedTarget): Pt[] => {
      const p = (t.entry?.params ?? {}) as Record<string, number>
      const { x, y, w, h } = t.frame
      const unit = t.entry
        ? [['topLeftX', 'topLeftY'], ['topRightX', 'topRightY'], ['bottomRightX', 'bottomRightY'], ['bottomLeftX', 'bottomLeftY']]
            .map(([kx, ky], i) => ({ x: p[kx] ?? [0, 1, 1, 0][i], y: p[ky] ?? [0, 0, 1, 1][i] }))
        : [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
      return unit.map((c) => applyMatrix(t.matrix, { x: x + c.x * w, y: y + c.y * h }))
    }

    /** Write `map` of the document points `from` as the target's corners, inside the caller's transaction. */
    const writeMapped = (t: FramedTarget, from: Pt[], map: PointMap): boolean => {
      const unit: Pt[] = []
      for (const p of from) {
        const q = map(p)
        if (!q) return false
        const local = applyMatrix(t.inverse, q)
        unit.push({ x: (local.x - t.frame.x) / t.frame.w, y: (local.y - t.frame.y) / t.frame.h })
      }
      return framed.write(t, PLANE_EFFECT, paramsFromCorners(unit))
    }

    const attach = () => {
      const grid = persp().getGrid()
      const plane = persp().activePlane()
      if (!grid || !plane) return say(tr(grid ? 'noPlane' : 'noGrid'))
      const done: Element[] = []
      let refused = ''
      svgCanvas.transact(tr('undo.attach'), () => {
        for (const el of selected()) {
          const t = framed.targetFor(el, EFFECT)
          if (!t) {
            refused = 'refusedKind'
            continue
          }
          const flat = frameCorners(t)
          const xs = flat.map((p) => p.x)
          const ys = flat.map((p) => p.y)
          const box = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
          const map = keepShapeMap(grid, plane, box)
          if (!map || !flat.every((p) => map(p)) || !writeMapped(t, flat, map)) {
            refused = 'refusedHorizon'
            continue
          }
          svgCanvas.setElementAttributes('Perspective plane', t.el, { [PLANE_ATTR]: plane })
          done.push(t.el)
        }
      })
      if (done.length) svgCanvas.selectOnly(done, true)
      if (refused) say(tr(refused))
    }

    const release = () => {
      const done: Element[] = []
      svgCanvas.transact(tr('undo.release'), () => {
        for (const el of selected()) {
          const on = attachedAt(el)
          if (!on) continue
          const t = framed.targetFor(on, EFFECT)
          if (t?.entry) framed.remove(t)
          const now = t?.el ?? on
          svgCanvas.setElementAttributes('Perspective plane', now, { [PLANE_ATTR]: null })
          done.push(now)
        }
      })
      if (done.length) svgCanvas.selectOnly(done, true)
    }

    // ---- the tool ----------------------------------------------------------------

    type Drag =
      | { kind: 'handle', id: Handle, grid: PerspectiveGrid, press: Pt }
      | { kind: 'move', el: Element, plane: Plane, press: Pt, from: Pt[] | null, copied: boolean }
    let drag: Drag | null = null
    let toolCtx: ToolContext | null = null

    /** The part of the drawing on screen, in document units, a little inside its edges. */
    const viewBox = (zoom: number) => {
      const frame = svgEditor.automation.frame()
      const r = svgEditor.workarea.getBoundingClientRect()
      // the side panel lies over the canvas: what it covers is not in view
      const panel = svgEditor.$id('sidepanel_content')?.getBoundingClientRect()
      const right = panel && panel.width && panel.left > r.left ? Math.min(r.right, panel.left) : r.right
      const a = clientToDoc(frame, r.left, r.top)
      const b = clientToDoc(frame, right, r.bottom)
      const m = 16 / zoom
      return { x0: a.x + m, y0: a.y + m, x1: b.x - m, y1: b.y - m }
    }

    /** Handles as shown: a vanishing point off screen waits at the edge of the view. */
    const shownHandles = (grid: PerspectiveGrid, zoom: number) => {
      const v = viewBox(zoom)
      return gridHandles(grid, 1 / zoom).map((h) => {
        if (!h.id.startsWith('vp')) return { ...h, off: false, towards: h.at }
        const at = { x: Math.min(Math.max(h.at.x, v.x0), v.x1), y: Math.min(Math.max(h.at.y, v.y0), v.y1) }
        return { id: h.id, at, off: at.x !== h.at.x || at.y !== h.at.y, towards: h.at }
      })
    }

    const handleAt = (grid: PerspectiveGrid, p: Pt, zoom: number): Handle | null => {
      let best: Handle | null = null
      let bestDist = GRAB_PX / zoom
      for (const h of shownHandles(grid, zoom)) {
        const dist = Math.hypot(h.at.x - p.x, h.at.y - p.y)
        if (dist <= bestDist) {
          best = h.id
          bestDist = dist
        }
      }
      return best
    }

    const drawHandles = (ctx: ToolContext) => {
      ctx.clearOverlays()
      const grid = persp().getGrid()
      if (!grid || !persp().isVisible()) return
      const s = 5 / ctx.zoom
      const marks = shownHandles(grid, ctx.zoom).map((h) => {
        const attrs = { fill: '#fff', stroke: '#222', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'data-persp-handle': h.id }
        const { x, y } = h.at
        if (h.off) { // an arrow pointing to where the vanishing point is
          const a = Math.atan2(h.towards.y - y, h.towards.x - x)
          const point = (angle: number, r: number) => `${x + Math.cos(angle) * r},${y + Math.sin(angle) * r}`
          return mk('polygon', { ...attrs, fill: '#222', points: [point(a, 2 * s), point(a + 2.5, 1.6 * s), point(a - 2.5, 1.6 * s)].join(' ') })
        }
        if (h.id.startsWith('vp')) return mk('polygon', { ...attrs, points: `${x},${y - 1.4 * s} ${x + 1.4 * s},${y} ${x},${y + 1.4 * s} ${x - 1.4 * s},${y}` })
        if (h.id === 'horizon' || h.id === 'ground') return mk('circle', { ...attrs, cx: x, cy: y, r: s })
        return mk('rect', { ...attrs, x: x - s * 0.8, y: y - s * 0.8, width: 1.6 * s, height: 1.6 * s })
      })
      ctx.addOverlay(mk('g', { 'pointer-events': 'none' }, marks))
    }

    const refresh = () => {
      renderLines()
      renderBar()
      if (toolCtx && svgCanvas.getMode() === 'perspective' && drag?.kind !== 'move') drawHandles(toolCtx)
    }

    const createGrid = () => {
      const { w, h } = svgCanvas.getResolution()
      persp().setGrid(defaultGrid(w, h), tr('undo.create'))
    }

    /** Slide the moved shape so the pointer's travel, on its plane, moves it; with snapping, by the grid. */
    const moveTo = (d: Drag & { kind: 'move' }, at: Pt, shift: boolean) => {
      const grid = persp().getGrid()
      const t = framed.targetFor(d.el, EFFECT)
      if (!grid || !t?.entry) return
      d.from ??= shownCorners(t)
      let to = at
      if (config.gridSnapping) { // the lower left corner lands on a gridline intersection
        const anchor = toPlane(grid, d.plane, d.from[3])
        const a = toPlane(grid, d.plane, d.press)
        const b = toPlane(grid, d.plane, at)
        if (anchor && a && b) {
          const snap = (n: number) => Math.round(n / grid.cell) * grid.cell
          const moved = { x: a.x + snap(anchor.x + b.x - a.x) - anchor.x, y: a.y + snap(anchor.y + b.y - a.y) - anchor.y }
          to = toPage(grid, d.plane, moved) ?? at
        }
      }
      const map = slideMap(grid, d.plane, d.press, to, shift)
      if (map && d.from.every((p) => map(p))) writeMapped(t, d.from, map)
    }

    svgCanvas.registerTool({
      id: 'perspective',
      undoLabel: 'Edit perspective grid',
      wantsHover: true,

      activate (ctx) {
        toolCtx = ctx
        drag = null
        if (!persp().getGrid()) createGrid()
        persp().setVisible(true)
        drawHandles(ctx)
      },

      deactivate (ctx) {
        drag = null
        toolCtx = null
        ctx.clearOverlays()
      },

      pointerDown (ctx, ev: ToolEvent) {
        drag = null
        const grid = persp().getGrid()
        if (!grid) {
          createGrid()
          return
        }
        const at = space.docPoint(ev)
        const id = handleAt(grid, at, ctx.zoom)
        if (id) {
          drag = { kind: 'handle', id, grid, press: at }
          return
        }
        const el = attachedAt(svgCanvas.getMouseTarget(ev.event))
        if (el) {
          svgCanvas.selectOnly([el], true)
          persp().setPlane(planeOf(el))
          drag = { kind: 'move', el, plane: planeOf(el), press: at, from: null, copied: false }
        } else {
          svgCanvas.clearSelection()
        }
      },

      pointerMove (ctx, ev) {
        const at = space.docPoint(ev)
        if (!drag) {
          const grid = persp().getGrid()
          svgCanvas.setCursorHint(grid && handleAt(grid, at, ctx.zoom) ? 'grab' : attachedAt(ev.event.target as Element) ? 'move' : null)
          return
        }
        if (!ev.dragging) return
        if (drag.kind === 'handle') {
          persp().writeGrid(dragHandle(drag.grid, drag.id, drag.press, at, ev.mods.shift, 1 / ctx.zoom))
          renderLines()
          drawHandles(ctx)
          return
        }
        ctx.relabel(tr(ev.mods.alt ? 'undo.copy' : 'undo.move'))
        if (ev.mods.alt && !drag.copied) {
          svgCanvas.cloneSelectedElements(0, 0)
          const copy = selected()[0]
          if (copy) drag.el = copy
          drag.copied = true
        }
        ctx.clearOverlays()
        moveTo(drag, at, ev.mods.shift)
      },

      pointerUp (ctx) {
        const d = drag
        drag = null
        svgCanvas.setCursorHint(null)
        if (d?.kind === 'move') {
          const now = selected()[0]
          if (now) svgCanvas.selectorManager.requestSelector(now).resize()
        }
        drawHandles(ctx)
      },

      cancel () {
        drag = null
        refresh()
      },

      keyDown (_ctx, ev) {
        const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
        const dir = arrows[ev.key]
        const grid = persp().getGrid()
        const el = attachedAt(selected()[0] ?? null)
        if (!dir || !grid || !el || ev.ctrlKey || ev.metaKey) return false
        const t = framed.targetFor(el, EFFECT)
        if (!t?.entry) return false
        const from = shownCorners(t)
        const step = (ev.shiftKey ? 10 : 1) / svgCanvas.getZoom()
        const mid = { x: (from[0].x + from[2].x) / 2, y: (from[0].y + from[2].y) / 2 }
        const map = slideMap(grid, planeOf(el), mid, { x: mid.x + dir[0] * step, y: mid.y + dir[1] * step })
        if (map && from.every((p) => map(p))) svgCanvas.transact(tr('undo.move'), () => { writeMapped(t, from, map) })
        return true
      },

      options: () => {
        const grid = persp().getGrid()
        if (!grid) return []
        const length = (id: keyof PerspectiveGrid & string, label: string, extra: Partial<import('@svgedit/svgcanvas').ToolOption> = {}) =>
          ({ id, type: 'number' as const, label: tr(label), value: Math.round(grid[id] * 100) / 100, length: true, ...extra })
        return [
          { id: 'kind', type: 'select', label: tr('kind'), value: String(grid.kind), rank: 9, choices: [{ value: '1', label: tr('kind1') }, { value: '2', label: tr('kind2') }] },
          length('cell', 'cell', { min: 0.5, rank: 9 }),
          length('vpLeft', grid.kind === 1 ? 'vp' : 'vpLeft', { rank: 8 }),
          ...(grid.kind === 2 ? [length('vpRight', 'vpRight', { rank: 8 })] : []),
          length('horizon', 'horizon', { rank: 7 }),
          length('distance', 'distance', { min: 1, title: tr('distanceTitle'), rank: 4 }),
          length('extent', 'extent', { min: 1, rank: 3 }),
          length('height', 'height', { min: 1, rank: 3 }),
          ...(selected().length ? [{ id: 'attach', type: 'button' as const, label: tr('attach'), value: false, rank: 6 }] : []),
          ...(selected().some((el) => attachedAt(el)) ? [{ id: 'release', type: 'button' as const, label: tr('release'), value: false, rank: 5 }] : []),
          { id: 'reset', type: 'button', label: tr('reset'), value: false, rank: 2 },
          { id: 'remove', type: 'button', label: tr('remove'), value: false, rank: 1 }
        ]
      },

      setOption (id, value) {
        if (id === 'attach') return attach()
        if (id === 'release') return release()
        const grid = persp().getGrid()
        if (!grid) return
        if (id === 'remove') {
          persp().setGrid(null, tr('undo.remove'))
          svgCanvas.setMode('select')
          return
        }
        const { w, h } = svgCanvas.getResolution()
        let next: PerspectiveGrid
        if (id === 'reset') next = defaultGrid(w, h, grid.kind)
        else if (id === 'kind') next = { ...grid, kind: value === '1' ? 1 : 2, vpLeft: defaultGrid(w, h, value === '1' ? 1 : 2).vpLeft }
        else next = { ...grid, [id]: Number(value) }
        persp().setGrid(next, tr('undo.edit'))
        refresh()
      }
    })

    // ---- commands ------------------------------------------------------------------

    const hasGrid = () => (persp().getGrid() ? true : tr('noGrid'))
    svgEditor.commands.register({
      id: 'persp_toggle',
      label: `${name}:commands.toggle`,
      group: 'View',
      run: () => {
        if (!persp().getGrid()) createGrid()
        else persp().setVisible(!persp().isVisible())
      }
    })
    for (const plane of [...PLANES, 'none'] as const) {
      svgEditor.commands.register({
        id: `persp_plane_${plane}`,
        label: `${name}:commands.plane_${plane}`,
        group: 'View',
        enabled: hasGrid,
        run: () => {
          persp().setVisible(true)
          persp().setPlane(plane)
        }
      })
    }
    svgEditor.commands.register({
      id: 'persp_attach',
      label: `${name}:commands.attach`,
      group: 'Object',
      enabled: () => {
        if (!persp().activePlane()) return tr(persp().getGrid() ? 'noPlane' : 'noGrid')
        return selected().length ? true : tr('noSelection')
      },
      run: attach
    })
    svgEditor.commands.register({
      id: 'persp_release',
      label: `${name}:commands.release`,
      group: 'Object',
      enabled: () => (selected().some((el) => attachedAt(el)) ? true : tr('noAttached')),
      run: release
    })
    svgEditor.commands.register({
      id: 'persp_remove',
      label: `${name}:commands.remove`,
      group: 'View',
      enabled: hasGrid,
      run: () => { persp().setGrid(null, tr('undo.remove')) }
    })

    svgCanvas.bind('perspectiveChanged', () => refresh())
    svgCanvas.bind('perspectiveRefused', () => say(tr('refusedHorizon')))
    svgCanvas.bind('documentChanged', () => refresh())
    for (const ev of ['zoomChanged', 'elementChanged', 'canvasUpdated', 'onOpenedDocument', 'afterClear']) {
      svgCanvas.bind(ev, () => refresh())
    }

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      callback () {
        svgEditor.leftPanel.addTool('tool_perspective', { title: `${name}:buttons.0.title` })
        svgEditor.$svgEditor.append(bar)
        renderBar()
        // the off-screen vanishing point markers stay at the edge of the view
        svgEditor.workarea.addEventListener('scroll', () => {
          if (toolCtx && !drag && svgCanvas.getMode() === 'perspective') drawHandles(toolCtx)
        }, { passive: true, signal: svgEditor.listenerAbort.signal })
      }
    }
  }
})
