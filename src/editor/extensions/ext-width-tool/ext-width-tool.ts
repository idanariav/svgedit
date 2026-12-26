/**
 * @file ext-width-tool.ts
 *
 * Width tool: variable-width strokes edited on the canvas. Hovering a stroke shows a hollow diamond at the
 * closest spot, with the stroke's width there. Drag outward from the path to add a width point (or, on a
 * width point's side handle, to change it): both sides move together, Alt changes only the side being dragged.
 * Drag a width point's diamond along the path to slide it. Click one to select it, Delete removes the
 * selected point. The geometry is `width-outline.js` / `width-profile.js` and the stroke itself is
 * `drawWidthProfile` in `taper-stroke.js`; this file is the gesture, run as one undo step.
 *
 * Double-click a stroke to make a width point there without dragging. The selected point's numbers (place,
 * the two side widths, their total, Link sides, Adjust adjoining) are on the options bar; each edit is one undo step
 * (`editPoint` in `width-profile.ts`).
 *
 * Handles are drawn and grabbed in document units, so they keep their screen size under any transform. The points
 * shown are read from the drawing each time (a three-point taper as the points that draw it), and the selected one
 * is found again by its place, so Delete and the bar never act on a point that is no longer the one on show.
 *
 * Acts on the selected stroke, or with none selected on the one under the pointer. A line or polyline
 * becomes a path the first time a width point is made. The profile runs along every piece of a compound path, and each
 * shows the points. On a closed piece the two ends of the profile are one place: they are widened together and do not
 * slide. Not done: several points at once, a copy by Alt-dragging the diamond and steps (dropping a point on another) —
 * see `roadmap/appearance.md`.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/distort/width.rs`,
 * MIT OR Apache-2.0.
 *
 * @license MIT
 */

import { centerlines, pointAt, locate, type Centerline } from '@svgedit/svgcanvas/core/width-outline.ts'
import { profileAt, withPoint, withoutPoint, movedPoint, editPoint, isProfile, taperProfile, parseTaper, SAME_T, TAPER_ATTR, type PointChange, type WidthPoint } from '@svgedit/svgcanvas/core/width-profile.ts'
import { invert } from '@svgedit/svgcanvas/core/gradient-edit.ts'
import { toolSpace } from '../../toolSpace.ts'
import { refreshToolOptions } from '../../panels/toolOptionsBar.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'width-tool'

/** How close (screen px) the pointer must be to a width point's diamond or side handle to take it. */
export const GRAB_PX = 9
/** How close (screen px) to the stroke's edge a press must be to add a width point there. */
export const NEAR_PX = 14
const INK = '#2b7fff'
const SVG_NS = 'http://www.w3.org/2000/svg'

const UNIFORM: Array<[number, number, number]> = [[0, 1, 1], [1, 1, 1]]

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    interface Target {
      el: Element
      /** the centerline of each piece (see `centerlines`) */
      lines: Centerline[]
      /** half the stroke's full width */
      half: number
      /** `[t, left, right]` per width point */
      points: Array<[number, number, number]>
      /** local → layer */
      matrix: { a: number, b: number, c: number, d: number, e: number, f: number }
      inverse: { a: number, b: number, c: number, d: number, e: number, f: number }
    }
    /**
     * The stroke being worked on: its element, its centerline in the element's own coordinates, the stroke's
     * full width, the profile and the element's transform to the layer.
     */

    let target: Target | null = null
    /**
     * The width point a click selected: its element, and where it was in the profile (its place `t`, its index and how many
     * points there were). Read it through `selection()`: the drawing may have changed under it (undo, a command).
     */
    let selected: { el: Element, t: number, index: number, count: number } | null = null
    let drag: { mode: 'width' | 'move', /** the piece pressed on */ piece: number, index: number, /** the point pressed on, -1 for a new one */ existing: number, side: (('left' | 'right') | null), t: number, points0: WidthPoint[], moved: boolean, press: { x: number, y: number }, create?: boolean } | null = null
    /** the numeric editor's two switches (kept for the session, like the Blend tool's defaults) */
    const editing = { linked: false, adjoining: false }
    const tr = (key: string) => svgEditor.i18next.t(`${name}:${key}`)
    type Pt = { x: number, y: number }
    type Mark = { index: number, piece: number, t: number, p: Pt, n: Pt, l: Pt, r: Pt }
    type Hit = { kind: 'center', m: Mark } | { kind: 'handle', side: 'left' | 'right', m: Mark } | { kind: 'stroke', piece: number, loc: ReturnType<typeof locate> }
    /**
     * A point's mark: where, and the two side edges (local coordinates).
     * */

    /** the diamond shown where a press would add a point */
    let hover: { p: Pt, l: Pt, r: Pt } | null = null

    /** Document units for the pointer and the stroke alike, through every group above it (`toolSpace.ts`). */
    const space = toolSpace(svgCanvas)

    /** The target for an element, or null when it cannot take a width profile. */
    const targetFor = (el: Element | null | undefined): Target | null => {
      if (!el || !svgCanvas.canWidthStroke(el)) return null
      let d
      let width
      if (el.hasAttribute('se:taper-d')) {
        d = el.getAttribute('se:taper-d')
        width = parseFloat((el.getAttribute('se:taper-style') || '').split('|')[0])
      } else {
        const real = svgCanvas.getArrowSourcePoints(el)
        const pts = real || (el.tagName === 'line'
          ? [{ x: Number(el.getAttribute('x1')), y: Number(el.getAttribute('y1')) }, { x: Number(el.getAttribute('x2')), y: Number(el.getAttribute('y2')) }]
          : el.tagName === 'polyline'
            ? (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number).reduce((acc, v, i, a) => (i % 2 ? acc : [...acc, { x: v, y: a[i + 1] }]), ([] as Pt[]))
            : null)
        d = pts ? pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ') : el.getAttribute('d')
        width = parseFloat(el.getAttribute('stroke-width') ?? '')
      }
      const lines = centerlines(d ?? '')
      if (!lines.length || !(width > 0)) return null
      const matrix = space.localToDoc(el)
      if (!matrix) return null
      const inverse = invert(matrix) ?? { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
      const points = svgCanvas.getWidthProfile(el) ?? taperProfile(parseTaper(el.getAttribute(TAPER_ATTR))) ?? UNIFORM.map((p) => ([...p] as [number, number, number]))
      return { el, lines, half: width / 2, points, matrix, inverse }
    }

    /** Select the point at `index` of an element's stroke (nothing when there is none). */
    const select = (el: Element, index: number) => {
      const points = targetFor(el)?.points
      selected = points?.[index] ? { el, t: points[index][0], index, count: points.length } : null
    }

    /**
     * The selected point as the drawing has it now, or null when it is gone or its stroke is no longer selected. It is the
     * point at the same place; failing that (its move was undone) the one at the same index of as many points.
     */
    const selection = (): { t: Target, index: number } | null => {
      if (!selected?.el.isConnected || !svgCanvas.getSelectedElements().includes(selected.el)) return null
      const t = targetFor(selected.el)
      if (!t) return null
      const { t: place, index, count } = selected
      const there = (p: [number, number, number] | undefined) => p !== undefined && Math.abs(p[0] - place) <= SAME_T
      let found = there(t.points[index]) ? index : t.points.findIndex(there)
      if (found < 0 && t.points.length === count) found = index
      return found < 0 ? null : { t, index: found }
    }

    const apply = (m: { a: number, b: number, c: number, d: number, e: number, f: number }, p: Pt) => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f })
    const toLocal = (t: Target, ev: import('@svgedit/svgcanvas').ToolEvent) => apply(t.inverse, space.docPoint(ev))

    const selectedTarget = (): Target | null => {
      for (const el of svgCanvas.getSelectedElements().filter(Boolean)) {
        const t = targetFor(el)
        if (t) return t
      }
      return null
    }

    /** The stroke a press or hover is about: the selected one, else the one under the pointer. */
    const pickTarget = (ev: import('@svgedit/svgcanvas').ToolEvent) => selectedTarget() ?? targetFor(svgCanvas.getMouseTarget(ev.event))

    /** The width points as the tool shows them, on every piece: where, the left normal and the two side edges (local coordinates). */
    const marks = (t: Target): Mark[] => t.lines.flatMap((line, piece) => t.points.map(([pt, l, r], index) => {
      const { p, n } = pointAt(line, pt)
      return {
        index,
        piece,
        t: pt,
        p,
        n,
        l: { x: p.x + n.x * t.half * l, y: p.y + n.y * t.half * l },
        r: { x: p.x - n.x * t.half * r, y: p.y - n.y * t.half * r }
      }
    }))

    /** Whether point `index` sits where a closed path's two ends meet. */
    const atSeam = (t: Target, points: ReadonlyArray<WidthPoint>, index: number): boolean =>
      t.lines.every((line) => line.closed) && (points[index][0] <= SAME_T || points[index][0] >= 1 - SAME_T)

    /** The ends of a closed path are one place: the other takes the widths of the one edited. */
    const joinSeam = (t: Target, points: WidthPoint[], index: number): WidthPoint[] => {
      if (index < 0 || !atSeam(t, points, index)) return points
      const [at, left, right] = points[index]
      return points.map((p): WidthPoint => Math.abs(p[0] - (1 - at)) <= SAME_T ? [p[0], left, right] : p)
    }

    const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

    /** The marks in document units: what the handles are drawn and grabbed in, whatever the stroke's transform. */
    const docMarks = (t: Target): Mark[] => marks(t).map((m) => ({ ...m, p: apply(t.matrix, m.p), l: apply(t.matrix, m.l), r: apply(t.matrix, m.r) }))

    /** What is under the pointer (`at`, document units): a point's diamond, one of its side handles, the stroke, or nothing. */
    const hit = (t: Target, at: Pt, zoom: number): Hit | null => {
      const grab = GRAB_PX / zoom
      const list = docMarks(t)
      for (const m of list) {
        if (dist(m.p, at) <= grab) return { kind: 'center', m }
      }
      for (const m of list) {
        if (dist(m.l, at) <= grab) return { kind: 'handle', side: 'left', m }
        if (dist(m.r, at) <= grab) return { kind: 'handle', side: 'right', m }
      }
      const local = apply(t.inverse, at)
      const near = t.lines.map((line, piece) => {
        const loc = locate(line, local)
        return { piece, loc, away: dist(apply(t.matrix, loc.p), at) }
      }).reduce((best, next) => next.away < best.away ? next : best)
      const { loc } = near
      const half = t.half * Math.max(...profileAt(t.points, loc.t))
      const on = apply(t.matrix, loc.p)
      const edge = apply(t.matrix, { x: loc.p.x + loc.n.x * half, y: loc.p.y + loc.n.y * half })
      if (near.away <= dist(on, edge) + NEAR_PX / zoom) return { kind: 'stroke', piece: near.piece, loc }
      return null
    }

    // ---- overlay ---------------------------------------------------------------

    const mk = (tag: string, attrs: Record<string, unknown>) => {
      const e = document.createElementNS(SVG_NS, tag)
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
      return e
    }

    const diamond = (p: { x: number; y: number; }, s: number, attrs: Record<string, unknown>) => mk('path', { d: `M${p.x},${p.y - s} L${p.x + s},${p.y} L${p.x},${p.y + s} L${p.x - s},${p.y} Z`, 'vector-effect': 'non-scaling-stroke', ...attrs })

    const draw = (ctx: import('@svgedit/svgcanvas').ToolContext) => {
      ctx.clearOverlays()
      const t = target
      if (!t) return
      const s = 5 / ctx.zoom
      const g = mk('g', { 'pointer-events': 'none' })
      const edge = { fill: '#fff', stroke: INK, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' }
      const at = selection()
      for (const m of docMarks(t)) {
        const on = at?.t.el === t.el && at.index === m.index
        g.append(
          mk('line', { x1: m.l.x, y1: m.l.y, x2: m.r.x, y2: m.r.y, stroke: INK, 'stroke-width': 1, 'stroke-dasharray': '3 3', 'vector-effect': 'non-scaling-stroke' }),
          mk('circle', { cx: m.l.x, cy: m.l.y, r: s * 0.7, ...edge }),
          mk('circle', { cx: m.r.x, cy: m.r.y, r: s * 0.7, ...edge }),
          diamond(m.p, s, { ...edge, fill: on ? INK : '#fff' })
        )
      }
      if (hover && !drag) {
        const [p, l, r] = [hover.p, hover.l, hover.r].map((q) => apply(t.matrix, q))
        g.append(
          mk('line', { x1: l.x, y1: l.y, x2: r.x, y2: r.y, stroke: INK, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' }),
          diamond(p, s, { ...edge, 'fill-opacity': 0 })
        )
      }
      ctx.addOverlay(g)
    }

    const hoverAt = (t: Target, hitResult: Hit | null) => {
      if (!hitResult || hitResult.kind !== 'stroke') return null
      const { loc } = hitResult
      const [l, r] = profileAt(t.points, loc.t)
      return {
        p: loc.p,
        l: { x: loc.p.x + loc.n.x * t.half * l, y: loc.p.y + loc.n.y * t.half * l },
        r: { x: loc.p.x - loc.n.x * t.half * r, y: loc.p.y - loc.n.y * t.half * r }
      }
    }

    // ---- editing ---------------------------------------------------------------

    /** The profile for the drag at pointer `q` (local coordinates). */
    const profileFor = (t: Target, q: Pt, alt: boolean) => {
      const d = drag as NonNullable<typeof drag>
      const line = t.lines[d.piece]
      if (d.mode === 'move') {
        // the seam stays where the ends meet
        return atSeam(t, d.points0, d.existing) ? d.points0 : movedPoint(d.points0, d.existing, locate(line, q).t)
      }
      const { p, n } = pointAt(line, d.t)
      const off = ((q.x - p.x) * n.x + (q.y - p.y) * n.y) / t.half // + on the left side
      // an existing point by its index: the two halves of a step share a place
      const [l0, r0] = d.existing >= 0 ? [d.points0[d.existing][1], d.points0[d.existing][2]] : profileAt(d.points0, d.t)
      let left = l0
      let right = r0
      if (alt && d.side === 'left') left = Math.max(0, off)
      else if (alt && d.side === 'right') right = Math.max(0, -off)
      else if (alt) {
        left = off > 0 ? off : l0
        right = off < 0 ? -off : r0
      } else {
        left = Math.abs(off)
        right = Math.abs(off)
      }
      if (d.existing < 0) return withPoint(d.points0, d.t, left, right)
      return joinSeam(t, d.points0.map((point, i): WidthPoint => i === d.existing ? [point[0], left, right] : point), d.existing)
    }

    const write = (el: Element, points: Array<[number, number, number]>) => svgCanvas.drawWidthProfile(el, points, true)

    const redraw = (t: Target, points: Array<[number, number, number]>) => {
      if (!isProfile(points)) return
      const el = t.el.tagName === 'path' ? t.el : svgCanvas.widthStrokeAsPath(t.el)
      if (!write(el, points)) return
      if (el !== t.el) svgCanvas.selectOnly([el], true) // a line became a path
      t.el = el
      t.points = points
    }

    const finish = (changed: Element[]) => {
      for (const el of changed) {
        if (svgCanvas.getSelectedElements().includes(el)) svgCanvas.selectorManager.requestSelector(el).resize()
      }
    }

    let toolCtx: import('@svgedit/svgcanvas').ToolContext | null = null

    /** Between gestures: show the points of the stroke as the drawing has them now. */
    const redrawIdle = () => {
      if (!toolCtx || drag || svgCanvas.getMode() !== 'width') return
      target = selectedTarget() ?? (target?.el.isConnected ? targetFor(target.el) : null)
      hover = null
      draw(toolCtx)
      refreshToolOptions(svgEditor)
    }

    svgCanvas.registerTool({
      id: 'width',
      undoLabel: 'Width',
      wantsHover: true,
      keepOverlays: true,

      activate (ctx) {
        toolCtx = ctx
        target = null
        drag = null
        hover = null
      },

      deactivate (ctx) {
        target = null
        drag = null
        hover = null
        selected = null
        ctx.clearOverlays()
      },

      pointerDown (ctx, ev) {
        drag = null
        target = pickTarget(ev)
        if (!target) {
          ctx.clearOverlays()
          return
        }
        if (!svgCanvas.getSelectedElements().includes(target.el)) svgCanvas.selectOnly([target.el], true)
        const h = hit(target, space.docPoint(ev), ctx.zoom)
        if (!h) {
          draw(ctx)
          return
        }
        const press = { x: ev.screenX, y: ev.screenY }
        const points0 = target.points.map((p): WidthPoint => [p[0], p[1], p[2]])
        svgCanvas.setCursorHint(h.kind === 'center' ? 'grabbing' : null)
        if (h.kind === 'center') {
          drag = { mode: 'move', piece: h.m.piece, index: h.m.index, existing: h.m.index, side: null, t: h.m.t, points0, moved: false, press }
          select(target.el, h.m.index)
        } else if (h.kind === 'handle') {
          drag = { mode: 'width', piece: h.m.piece, index: h.m.index, existing: h.m.index, side: h.side, t: h.m.t, points0, moved: false, press }
          select(target.el, h.m.index)
        } else {
          // A double-click makes a point where it lands (no drag needed): the press becomes the point, kept on release.
          drag = { mode: 'width', piece: h.piece, index: -1, existing: -1, side: null, t: h.loc.t, points0, moved: false, press, create: ev.event.detail >= 2 }
        }
        draw(ctx)
      },

      pointerMove (ctx, ev) {
        if (!drag) {
          // Hover: the stroke under the pointer, with a diamond where a point would go.
          const t = pickTarget(ev)
          target = t
          const over = t ? hit(t, space.docPoint(ev), ctx.zoom) : null
          hover = t ? hoverAt(t, over) : null
          // The cursor says what a press would do: add a point, grab a point, or take a side handle.
          const cursors: Record<string, string> = { stroke: 'add', center: 'grab', handle: 'pointer' }
          svgCanvas.setCursorHint(over ? cursors[over.kind] : null)
          draw(ctx)
          return
        }
        if (!target) return
        if (!drag.moved && !ev.dragging) return
        drag.moved = true
        const points = profileFor(target, toLocal(target, ev), ev.mods.alt)
        const { t: dragT } = drag
        if (drag.index < 0) drag.index = points.findIndex((p) => Math.abs(p[0] - dragT) < 1e-6)
        redraw(target, points)
        draw(ctx)
      },

      pointerUp (ctx) {
        const d = drag
        drag = null
        svgCanvas.setCursorHint(null) // the pointer moves again before it needs a hint
        if (d?.create && target && !d.moved) {
          const [l, r] = profileAt(d.points0, d.t)
          const points = withPoint(d.points0, d.t, l, r)
          redraw(target, points)
          select(target.el, points.findIndex((p) => Math.abs(p[0] - d.t) < SAME_T))
          finish([target.el])
          draw(ctx)
          refreshToolOptions(svgEditor)
          return undefined
        }
        if (!d || !target || !d.moved) {
          // A click: it selected a width point (or nothing) and changes no drawing.
          if (target) draw(ctx)
          refreshToolOptions(svgEditor)
          return 'cancel'
        }
        select(target.el, d.index)
        finish([target.el])
        draw(ctx)
        refreshToolOptions(svgEditor)
        return undefined
      },

      keyDown (ctx, ev) {
        if (ev.key !== 'Delete' && ev.key !== 'Backspace') return false
        const at = selection()
        if (!at) return false
        // With a point selected the key is the tool's even when the point has to stay (a profile keeps two): it must not
        // fall through to deleting the stroke.
        ev.preventDefault()
        const { t: { el, points }, index } = at
        if (points.length <= 2) return true
        // the two points of a closed path's seam go together
        const t = at.t
        const other = atSeam(t, points, index) ? points.findIndex((p) => Math.abs(p[0] - (1 - points[index][0])) <= SAME_T) : -1
        const gone = other < 0 || points.length <= 3 ? [index] : [index, other]
        const rest = gone.sort((x, y) => y - x).reduce((left, i) => withoutPoint(left, i), points)
        svgCanvas.transact('Delete width point', () => write(el, rest))
        selected = null
        target = targetFor(el)
        finish([el])
        draw(ctx)
        refreshToolOptions(svgEditor)
        return true
      },

      options: () => {
        const at = selection()
        // a plain stroke has no numbers until it has a width point
        const t = at && (svgCanvas.getWidthProfile(at.t.el) || at.t.el.hasAttribute(TAPER_ATTR)) ? at.t : null
        const p = t && at ? t.points[at.index] : null
        if (!t || !p) return []
        const units = (factor: number) => Math.round(factor * t.half * 100) / 100
        const step = Math.max(0.1, Math.round(t.half * 10) / 100)
        return [
          { id: 'pos', type: 'number', label: tr('place'), title: tr('placeTitle'), value: Math.round(p[0] * 1000) / 10, min: 0, max: 100, step: 1, rank: 7 },
          { id: 'left', type: 'number', label: tr('left'), title: tr('sideTitle'), value: units(p[1]), min: 0, step, rank: 8 },
          { id: 'right', type: 'number', label: tr('right'), title: tr('sideTitle'), value: units(p[2]), min: 0, step, rank: 8 },
          { id: 'total', type: 'number', label: tr('total'), title: tr('totalTitle'), value: units(p[1] + p[2]), min: 0, step, rank: 6 },
          { id: 'linked', type: 'checkbox', label: tr('link'), title: tr('linkTitle'), value: editing.linked, rank: 4 },
          { id: 'adjoining', type: 'checkbox', label: tr('adjoining'), title: tr('adjoiningTitle'), value: editing.adjoining, rank: 3 }
        ]
      },

      setOption: (id, value) => {
        if (id === 'linked' || id === 'adjoining') {
          editing[id] = Boolean(value)
          return
        }
        const at = selection()
        const n = Number(value)
        if (!at || !Number.isFinite(n)) return
        const { t: { el, half, points: profile }, index } = at
        if (id === 'pos' && atSeam(at.t, profile, index)) return
        const change: PointChange | null = {
          pos: { t: n / 100 },
          left: { left: n / half },
          right: { right: n / half },
          total: { total: n / half }
        }[id] ?? null
        if (!change) return
        const next = joinSeam(at.t, editPoint(profile, index, change, editing), index)
        if (JSON.stringify(next) === JSON.stringify(profile)) return
        svgCanvas.transact('Width point', () => write(el, next))
        select(el, index)
        target = targetFor(el)
        finish([el])
        if (toolCtx) draw(toolCtx)
      },

      cancel () {
        drag = null
        redrawIdle() // a click, or a rolled-back drag, has just cleared the overlay
      }
    })

    svgCanvas.bind('selectedChanged', () => redrawIdle())
    svgCanvas.bind('elementChanged', () => redrawIdle())

    return {
      name: svgEditor.i18next.t(`${name}:name`),

      callback () {
        const title = `${name}:buttons.0.title`
        svgEditor.leftPanel.addTool('tool_width', { title })
      }
    }
  }
})
