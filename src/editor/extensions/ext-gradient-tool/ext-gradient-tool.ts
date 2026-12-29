/**
 * @file ext-gradient-tool.ts
 *
 * Gradient tool: edit the gradient of the selected shape on the canvas. A bar runs from a round start handle to
 * a square end handle; coloured chips under it are the stops. Drag the start handle (or the bar) to move the
 * gradient, the end handle to change its length and angle (Shift = 45° steps; on a radial gradient it sets the
 * radius), click the bar to add a stop, drag a stop to move it (Alt drags a copy), drag it off the bar to delete
 * it, double-click it for its colour, Delete removes the selected one. A radial gradient also shows its extent
 * (a dashed ellipse) and a focal dot to drag off-centre (back onto the centre to centre it again).
 *
 * The maths and the DOM edits are `core/gradient-edit.js`: the units (`objectBoundingBox` / `userSpaceOnUse`)
 * and `gradientTransform` are kept, only the geometry attributes and the stops change. A gradient that other
 * elements share is copied for this one first (clone-on-write). Every gesture is one undo step (the tool
 * registry's transaction).
 *
 * Works on the fill, or the stroke when only that is a gradient. Choosing Fill or Stroke on the options bar holds the
 * tool to that paint: a shape whose chosen paint can take a gradient but has none shows no annotator. A press-and-drag on a
 * shape whose chosen paint is a plain colour (or none) makes a linear gradient along the drag (a radial one centred on the press, with the options bar's New set to Radial), in the same gesture: the
 * shape's colour fading to white (black for a light colour; white to black for no paint), written through the model
 * (`model/edit.ts`), then the end handle follows the pointer; a click on the shape makes the default left-to-right one (a click off it
 * changes nothing). Not yet:
 * snapping, rotating or squashing a radial gradient (its `gradientTransform`), groups — see `roadmap.md`.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/xform/gradient.rs`
 * (the annotator), MIT OR Apache-2.0.
 *
 * @license MIT
 */

import {
  IDENTITY, multiply, invert, applyMatrix, readGradient, gradientOf, ensureOwnGradient, ownStops, setLinear, setRadial,
  addStop, copyStop, placeStop, removeStop, setStopColor, gradientToLocal, paintValue, findById, defaultStopColors, linearGradientNode, radialGradientNode
} from '@svgedit/svgcanvas/core/gradient-edit.ts'
import { addDefinition, setPaintById } from '@svgedit/svgcanvas/core/model/edit.ts'
import { paintFollowers } from '@svgedit/svgcanvas/core/paint-followers.ts'
import Paint from '@svgedit/svgcanvas/core/paint.ts'
import { parseCss, toHex } from '@svgedit/svgcanvas/core/color.ts'
import { closestRoot } from '../../domScope.ts'
import { toolSpace } from '../../toolSpace.ts'
import { editGradientStops, reverseStopNodes, distributeStopNodes } from '@svgedit/svgcanvas/core/gradient-stops.ts'
import type { StopOp } from '@svgedit/svgcanvas/core/gradient-stops.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'gradient-tool'

/** Hit radii and layout, in screen pixels. */
export const HANDLE = 6
const FOCAL_HIT = 4
const CENTRE_HIT = 9
const STOP_GAP = 11
const STOP_HIT = 7
const BAR_HIT = 4
/** A stop dragged farther than this from the bar is deleted on release. */
export const OFF_BAR = 24
const BAR = '#202020'
const LIGHT = '#f0f0f0'
const SVG_NS = 'http://www.w3.org/2000/svg'
const SHAPES = ['path', 'rect', 'ellipse', 'circle', 'line', 'polyline', 'polygon', 'text']

const mk = (tag: string, attrs: Record<string, unknown>) => {
  const e = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}

const sub = (p: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, q: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point) => ({ x: p.x - q.x, y: p.y - q.y })
const add = (p: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, q: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point) => ({ x: p.x + q.x, y: p.y + q.y })
const dist = (p: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, q: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point) => Math.hypot(p.x - q.x, p.y - q.y)

/** `#rrggbb` and alpha of any CSS colour (core/color.ts); opaque black for what is not one (`currentColor`). */
const readColor = (color: string) => {
  const c = parseCss(color)
  return c ? { hex: toHex([c.r, c.g, c.b]), alpha: c.a } : { hex: '#000000', alpha: 1 }
}

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $req } = svgCanvas
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const tr = (key: string) => svgEditor.i18next.t(`${name}:${key}`)

    interface Target {
      el: Element
      prop: 'fill' | 'stroke'
      grad: Element
      model: import('@svgedit/svgcanvas/core/gradient-edit.ts').GradientModel
      /** gradient space → document */
      T: { a: number, b: number, c: number, d: number, e: number, f: number }
      Tinv: { a: number, b: number, c: number, d: number, e: number, f: number } | null
    }
    /**
     * The gradient being edited: the element and paint, the gradient element, its model (`readGradient`), and the
     * matrix from gradient space to document units (the model's `toLocal` under the element's transform).
     */

    type Part = { kind: string, index?: number, t?: number }
    /** Where a press landed on the annotator. */

    interface Drag {
      part: Part
      /** where the pointer went down, in document units */
      press: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point
      /** handle position minus `press` */
      grab: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point
      /** the geometry before the drag, in gradient space */
      base: { p1: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, p2: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, r: number, focal: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point }
      /** where the pointer went down, in screen pixels */
      screen: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point
      /** passed the click threshold */
      moved: boolean
      /** Alt held on a stop: drag a copy */
      copy: boolean
      /** the stop being dragged */
      node: Element | null
      index: number | undefined
      copied?: boolean
      pendingDelete?: boolean
    }
    /** A drag in progress. */

    /** The paint chosen on the options bar; null until one is: then the tool edits the gradient the shape has, fill first. */
    let chosen: 'fill' | 'stroke' | null = null
    /** The paint a new gradient goes on, and the one edited when both are gradients. */
    const preferred = () => chosen ?? 'fill'
    /** What a new gradient is: a press-and-drag sets its start and end (linear) or its centre and radius (radial). */
    let creating: 'linear' | 'radial' = 'linear'
    let target: Target | null = null
    /** The selected stop's element (follows a clone-on-write by index). */
    let selectedStop: Element | null = null
    let drag: Drag | null = null
    /** A press on a shape with no gradient: a drag past the click threshold gives it one, a click gives it the default. */
    let pending: { el: Element, onShape: boolean, prop: 'fill' | 'stroke', press: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, screen: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point } | null = null
    let hover: string | null = null
    let toolCtx: import('@svgedit/svgcanvas').ToolContext | null = null

    const scope = () => svgCanvas.getSvgContent()

    // ---- coordinates ------------------------------------------------------------

    /** Document units for the pointer and the shape alike, through every group above the shape (`toolSpace.ts`). */
    const space = toolSpace(svgCanvas)
    const docPoint = space.docPoint
    const localToDoc = space.localToDoc

    // ---- target ------------------------------------------------------------------

    const targetFor = (el: Element): Target | null => {
      if (!el || !SHAPES.includes(el.tagName.toLowerCase())) return null
      const order: Array<'fill' | 'stroke'> = preferred() === 'stroke' ? ['stroke', 'fill'] : ['fill', 'stroke']
      const prop = order.find((p) => gradientOf(scope(), el, p))
      if (!prop) return null
      return read(el, prop, (gradientOf(scope(), el, prop) as Element))
    }

    /** Read `grad` for `(el, prop)` into a target (null when the gradient cannot be edited). */
    const read = (el: Element, prop: 'fill' | 'stroke', grad: Element): Target | null => {
      let box = null
      try {
        const b = (el as SVGGraphicsElement).getBBox()
        box = { x: b.x, y: b.y, width: b.width, height: b.height }
      } catch (e) { /* not rendered */ }
      const model = readGradient(scope(), grad, box)
      const L = localToDoc(el)
      if (!model || !L) return null
      const T = multiply(L, model.toLocal)
      return { el, prop, grad, model, T, Tinv: invert(T) }
    }

    const selectedTarget = () => {
      const elems = svgCanvas.getSelectedElements().filter(Boolean)
      return elems.length === 1 ? targetFor(elems[0]) : null
    }

    /** What the tool itself works on: not the other paint's gradient while the chosen one is waiting for its own. */
    const toolTarget = (el: Element | null | undefined) => {
      const t = el ? targetFor(el) : null
      return t && chosen && t.prop !== chosen && creatable(el, chosen) ? null : t
    }
    const selectedToolTarget = () => {
      const elems = svgCanvas.getSelectedElements().filter(Boolean)
      return elems.length === 1 ? toolTarget(elems[0]) : null
    }

    /** Re-read the target's gradient after an edit. */
    const reread = (t: Target) => {
      const fresh = read(t.el, t.prop, t.grad)
      if (fresh) Object.assign(t, fresh)
      return fresh
    }

    // ---- creating -------------------------------------------------------------------

    /** A shape the press can give a gradient: it has an id, and its chosen paint is a plain colour or none (a stroke needs one). */
    const creatable = (el: Element | null | undefined, prop: 'fill' | 'stroke'): el is Element => {
      if (!el || !el.id || !SHAPES.includes(el.tagName.toLowerCase())) return false
      const paint = paintValue(el, prop)
      if (paint && /url\(/.test(paint)) return false
      return prop === 'fill' || (paint !== null && paint !== 'none')
    }

    /**
     * Give `(el, prop)` a new gradient (of the kind in `creating`) through the model: from `from` to `to` (document units; a
     * radial one has its centre at `from`), or across the box (a radial one fills it). Returns the gradient element, or null when the shape has no box to measure it by.
     */
    const createGradient = (el: Element, prop: 'fill' | 'stroke', from: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point | null, to: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point | null) => {
      let box = null
      try {
        const b = (el as SVGGraphicsElement).getBBox()
        box = { x: b.x, y: b.y, width: b.width, height: b.height }
      } catch (e) { /* not rendered */ }
      const toLocal = gradientToLocal(true, box, IDENTITY)
      const L = localToDoc(el)
      const Tinv = toLocal && L ? invert(multiply(L, toLocal)) : null
      if (!Tinv) return null
      const paint = paintValue(el, prop)
      const id = svgCanvas.getNextId()
      const from0 = paint && paint !== 'none' ? readColor(paint) : null
      const colors = defaultStopColors(from0?.hex ?? null)
      let node
      if (creating === 'radial') {
        const c = from ? applyMatrix(Tinv, from) : { x: 0.5, y: 0.5 }
        const edge = to ? applyMatrix(Tinv, to) : { x: 1, y: 0.5 }
        node = radialGradientNode(id, c, Math.hypot(edge.x - c.x, edge.y - c.y), colors, from0?.alpha)
      } else {
        node = linearGradientNode(id, from ? applyMatrix(Tinv, from) : { x: 0, y: 0 }, to ? applyMatrix(Tinv, to) : { x: 1, y: 0 }, colors, from0?.alpha)
      }
      // a stroke's generated copies follow on commit only, and this is the middle of a gesture
      const painted = [el, ...(prop === 'stroke' ? paintFollowers(el) : [])]
      svgCanvas.snapshotHistory.edit('Create gradient', (root) => painted.reduce((r, p) => setPaintById(r, p.id, prop, `url(#${id})`), addDefinition(root, node)))
      return findById(scope(), id)
    }

    // ---- geometry in document units ------------------------------------------------

    /** Bar start / end (a radial's centre and the point `r` to its right), focal point, stop positions. */
    const parts = (t: Target) => {
      const { model, T } = t
      const start = applyMatrix(T, model.p1)
      const end = applyMatrix(T, model.p2)
      const v = sub(end, start)
      const len = Math.hypot(v.x, v.y)
      const normal = len < 1e-9 ? { x: 0, y: 1 } : { x: -v.y / len, y: v.x / len }
      return { start, end, v, len, normal, focal: applyMatrix(T, model.focal), radial: model.kind === 'radial' }
    }

    const barPoint = (p: ReturnType<typeof parts>, offset: number) => ({ x: p.start.x + p.v.x * offset, y: p.start.y + p.v.y * offset })

    const hit = (t: Target, pt: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, zoom: number): Part | null => {
      const p = parts(t)
      const near = (q: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, px: number) => dist(q, pt) <= px / zoom
      const stops = t.model.stops
      for (let i = stops.length - 1; i >= 0; i--) {
        const q = barPoint(p, stops[i].offset)
        if (near({ x: q.x + p.normal.x * STOP_GAP / zoom, y: q.y + p.normal.y * STOP_GAP / zoom }, STOP_HIT)) return { kind: 'stop', index: i }
      }
      if (near(p.end, HANDLE)) return { kind: 'end' }
      if (p.radial && near(p.focal, FOCAL_HIT)) return { kind: 'focal' }
      if (near(p.start, p.radial ? CENTRE_HIT : HANDLE)) return { kind: 'start' }
      if (p.len > 1e-9) {
        const d = sub(pt, p.start)
        const along = (d.x * p.v.x + d.y * p.v.y) / (p.len * p.len)
        const across = d.x * p.normal.x + d.y * p.normal.y
        if (along >= 0 && along <= 1 && across >= -BAR_HIT / zoom && across <= (STOP_GAP + STOP_HIT) / zoom) return { kind: 'bar', t: along }
      }
      return null
    }

    // ---- overlay ----------------------------------------------------------------------

    const draw = (ctx: import('@svgedit/svgcanvas').ToolContext) => {
      ctx.clearOverlays()
      const t = target
      if (!t) return
      const z = ctx.zoom
      const p = parts(t)
      const g = mk('g', { 'pointer-events': 'none' })
      const line = (a: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, b: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, color: string, extra = {}) => mk('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: color, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', ...extra })
      if (p.radial) {
        const pts = []
        for (let i = 0; i < 64; i++) {
          const a = (i / 64) * Math.PI * 2
          const q = applyMatrix(t.T, { x: t.model.p1.x + t.model.r * Math.cos(a), y: t.model.p1.y + t.model.r * Math.sin(a) })
          pts.push(`${q.x},${q.y}`)
        }
        const ring = { points: pts.join(' '), fill: 'none', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' }
        g.append(mk('polygon', { ...ring, stroke: LIGHT }), mk('polygon', { ...ring, stroke: BAR, 'stroke-dasharray': '4 3' }))
      }
      const shade = 1 / z
      g.append(
        line({ x: p.start.x, y: p.start.y + shade }, { x: p.end.x, y: p.end.y + shade }, LIGHT),
        line(p.start, p.end, BAR)
      )
      const r = 4.5 / z
      t.model.stops.forEach((s, i) => {
        const q = barPoint(p, s.offset)
        const c = { x: q.x + p.normal.x * STOP_GAP / z, y: q.y + p.normal.y * STOP_GAP / z }
        const picked = s.node === selectedStop
        const pending = drag && drag.pendingDelete && drag.node === s.node
        g.append(
          line(q, c, BAR),
          mk('rect', {
            x: c.x - r,
            y: c.y - r,
            width: 2 * r,
            height: 2 * r,
            fill: s.color,
            'fill-opacity': pending ? 0.25 : Math.max(s.opacity, 0.15),
            stroke: picked ? '#2b7fff' : BAR,
            'stroke-width': picked ? 2 : 1,
            'vector-effect': 'non-scaling-stroke'
          })
        )
        if (hover === `stop${i}`) (g.lastChild as Element).setAttribute('stroke-width', '2')
      })
      const dot = (q: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, rad: number, fill: string, key: string | null) => mk('circle', { cx: q.x, cy: q.y, r: rad / z, fill: hover === key ? BAR : fill, stroke: BAR, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' })
      g.append(
        p.radial ? mk('circle', { cx: p.start.x, cy: p.start.y, r: 4.5 / z, fill: 'none', stroke: BAR, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' }) : dot(p.start, 4.5, '#fff', 'start'),
        mk('rect', { x: p.end.x - 4 / z, y: p.end.y - 4 / z, width: 8 / z, height: 8 / z, fill: hover === 'end' ? '#fff' : BAR, stroke: '#fff', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' })
      )
      if (p.radial) g.append(dot(p.focal, 2.5, '#fff', 'focal'))
      ctx.addOverlay(g)
    }

    const redrawIdle = () => {
      if (!toolCtx || drag || svgCanvas.getMode() !== 'gradient') return
      target = selectedToolTarget()
      if (!target || !target.model.stops.some((s) => s.node === selectedStop)) selectedStop = null
      hover = null
      draw(toolCtx)
    }

    /**
     * The registry clears the overlays when a gesture commits, which is after `pointerUp` returns, and an idle move only redraws
     * when the hovered part changes: draw the annotator again once the commit is done.
     */
    const redrawAfterCommit = () => { setTimeout(redrawIdle, 0) }

    // ---- editing -------------------------------------------------------------------------

    /**
     * Before the first change of a gesture (once): an unshared gradient with its own stops. Returns false if the
     * gradient cannot be read afterwards. The selected stop is carried over to the copy by index.
     */
    const own = (t: Target) => {
      const stopIndex = selectedStop ? t.model.stops.findIndex((s: { node: Element | null; }) => s.node === selectedStop) : -1
      t.grad = ensureOwnGradient(scope(), t.el, t.prop, t.grad, () => svgCanvas.getNextId())
      const stops = ownStops(scope(), t.grad)
      if (!reread(t)) return false
      selectedStop = stopIndex >= 0 ? stops[stopIndex] : null
      return true
    }

    /** Write the geometry in gradient space. */
    const writeGeometry = (t: Target, p1: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point, p2: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point | null, r: number, focal: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point) => {
      if (t.model.kind === 'linear') setLinear(t.grad, p1, (p2 as import('@svgedit/svgcanvas/core/gradient-edit.ts').Point))
      else setRadial(t.grad, p1, r, focal)
    }

    // ---- gestures ------------------------------------------------------------------------

    const moveGesture = (ctx: import('@svgedit/svgcanvas').ToolContext, ev: import('@svgedit/svgcanvas').ToolEvent, d: Drag) => {
      const t = target
      if (!t || !t.Tinv) return
      const { Tinv } = t
      const cur = docPoint(ev)
      const m = d.base
      const g = (q: import('@svgedit/svgcanvas/core/gradient-edit.ts').Point) => applyMatrix(Tinv, q)
      switch (d.part.kind) {
        case 'start':
        case 'bar': {
          const delta = sub(g(cur), g(d.press))
          writeGeometry(t, add(m.p1, delta), add(m.p2, delta), m.r, add(m.focal, delta))
          break
        }
        case 'end': {
          let q = add(cur, d.grab)
          if (ev.mods.shift && t.model.kind === 'linear') {
            const s = applyMatrix(t.T, m.p1)
            const v = sub(q, s)
            const step = Math.PI / 4
            const a = Math.round(Math.atan2(v.y, v.x) / step) * step
            const len = Math.hypot(v.x, v.y)
            q = { x: s.x + len * Math.cos(a), y: s.y + len * Math.sin(a) }
          }
          const gq = g(q)
          if (t.model.kind === 'linear') writeGeometry(t, m.p1, gq, 0, m.focal)
          else writeGeometry(t, m.p1, null, Math.max(dist(gq, m.p1), 1e-4), m.focal)
          break
        }
        case 'focal': {
          let f = g(add(cur, d.grab))
          const off = sub(f, m.p1)
          const len = Math.hypot(off.x, off.y)
          const max = m.r * 0.98
          if (len > max && len > 0) f = { x: m.p1.x + off.x / len * max, y: m.p1.y + off.y / len * max }
          if (dist(applyMatrix(t.T, f), applyMatrix(t.T, m.p1)) < 6 / ctx.zoom) f = { ...m.p1 }
          writeGeometry(t, m.p1, null, m.r, f)
          break
        }
        case 'stop': {
          const p = parts(t)
          if (p.len < 1e-9) break
          const dd = sub(cur, p.start)
          const along = (dd.x * p.v.x + dd.y * p.v.y) / (p.len * p.len)
          const across = Math.abs(dd.x * p.normal.x + dd.y * p.normal.y)
          if (d.copy && !d.copied) {
            d.node = copyStop((d.node as Element), along)
            d.copied = true
          }
          d.pendingDelete = across > OFF_BAR / ctx.zoom && t.model.stops.length > 2
          if (!d.pendingDelete) placeStop((d.node as Element), along)
          selectedStop = d.node
          break
        }
      }
      reread(t)
    }

    /** Open the colour dialog on a stop; applying is its own undo step. */
    const editStopColor = (stopNode: Element) => {
      const t = target
      if (!t) return
      const stop = t.model.stops.find((s) => s.node === stopNode)
      if (!stop) return
      const root = closestRoot($req('svgcanvas'))
      const dialog = document.createElement('se-color-dialog')
      const color = readColor(stop.color)
      dialog.paint = new Paint({ alpha: Math.round(stop.opacity * color.alpha * 100), solidColor: color.hex.slice(1) })
      dialog.type = 'fill'
      dialog.tabs = ['solid']
      dialog.i18next = svgEditor.i18next
      dialog.addEventListener('change', (evt) => {
        const paint = (evt as CustomEvent).detail.paint
        if (paint.type !== 'solidColor' || paint.solidColor === 'none') return
        const index = t.model.stops.indexOf(stop)
        svgCanvas.transact('Gradient stop colour', () => {
          if (!own(t)) return
          const node = ownStops(scope(), t.grad)[index]
          setStopColor(node, `#${paint.solidColor}`, paint.alpha / 100)
          selectedStop = node
        })
        redrawIdle()
      })
      ;(('body' in root ? root.body : null) ?? root).appendChild(dialog)
    }

    svgCanvas.registerTool({
      id: 'gradient',
      undoLabel: 'Edit gradient',
      wantsHover: true,

      activate (ctx) {
        toolCtx = ctx
        drag = null
        hover = null
        selectedStop = null
        target = selectedToolTarget()
        draw(ctx)
      },

      deactivate (ctx) {
        target = null
        drag = null
        pending = null
        hover = null
        selectedStop = null
        ctx.clearOverlays()
      },

      pointerDown (ctx, ev) {
        drag = null
        let t = selectedToolTarget()
        let part = t ? hit(t, docPoint(ev), ctx.zoom) : null
        if (!part) {
          // Not on the annotator of the selection: a pressed shape with a gradient becomes the target.
          const other = toolTarget(svgCanvas.getMouseTarget(ev.event))
          if (other) {
            t = other
            part = hit(t, docPoint(ev), ctx.zoom)
          }
        }
        pending = null
        if (!part) {
          // Nothing of an annotator was hit: a shape with no gradient yet (the pressed one, else the one selected) can get one
          const selected = svgCanvas.getSelectedElements().filter(Boolean)
          const pressed = svgCanvas.getMouseTarget(ev.event)
          const candidate = [pressed, selected.length === 1 ? selected[0] : null].find((e) => creatable(e, preferred()))
          if (candidate && candidate !== t?.el) {
            // a drag from anywhere gives the selected shape its gradient; a bare click must land on the shape
            const onShape = candidate === pressed || candidate.contains(ev.event.target as Node)
            pending = { el: candidate, onShape, prop: preferred(), press: docPoint(ev), screen: { x: ev.screenX, y: ev.screenY } }
          }
        }
        target = t
        if (!t) {
          selectedStop = null
          ctx.clearOverlays()
          return
        }
        if (svgCanvas.getSelectedElements().filter(Boolean)[0] !== t.el) svgCanvas.selectOnly([t.el], true)
        if (part) {
          svgCanvas.setCursorHint(part.kind === 'bar' ? 'add' : 'grabbing')
          const press = docPoint(ev)
          const m = t.model
          const handle = part.kind === 'end' ? parts(t).end : part.kind === 'focal' ? parts(t).focal : press
          drag = {
            part,
            press,
            grab: sub(handle, press),
            base: { p1: { ...m.p1 }, p2: { ...m.p2 }, r: m.r, focal: { ...m.focal } },
            screen: { x: ev.screenX, y: ev.screenY },
            moved: false,
            copy: part.kind === 'stop' && ev.mods.alt,
            node: part.kind === 'stop' ? m.stops[part.index as number].node : null,
            index: part.index
          }
          if (part.kind === 'stop') selectedStop = drag.node
        }
        draw(ctx)
      },

      pointerMove (ctx, ev) {
        if (pending && !drag) {
          if (!ev.dragging) return
          const p = pending
          pending = null
          const grad = createGradient(p.el, p.prop, p.press, docPoint(ev))
          if (!grad) return
          svgCanvas.selectOnly([p.el], true)
          const fresh = read(p.el, p.prop, grad)
          if (!fresh) return
          target = fresh
          selectedStop = null
          // the end handle follows the pointer from here on, as if it had been grabbed
          const m = fresh.model
          drag = {
            part: { kind: 'end' },
            press: p.press,
            grab: { x: 0, y: 0 },
            base: { p1: { ...m.p1 }, p2: { ...m.p2 }, r: m.r, focal: { ...m.focal } },
            screen: p.screen,
            moved: true,
            copy: false,
            node: null,
            index: undefined
          }
          svgCanvas.setCursorHint('grabbing')
          draw(ctx)
          return
        }
        if (!drag) {
          const part = target ? hit(target, docPoint(ev), ctx.zoom) : null
          const key = part ? (part.kind === 'stop' ? `stop${part.index}` : part.kind) : null
          // On the bar a press adds a stop; on a stop or a handle a drag moves it.
          svgCanvas.setCursorHint(part ? (part.kind === 'bar' ? 'add' : 'grab') : null)
          if (key !== hover) {
            hover = key
            draw(ctx)
          }
          return
        }
        if (!target) return
        if (!drag.moved) {
          if (!ev.dragging) return
          drag.moved = true
          if (!own(target)) return
          // The copy of a shared gradient has its own stop nodes: find ours again by index.
          if (drag.part.kind === 'stop') drag.node = target.model.stops[drag.index as number].node
        }
        moveGesture(ctx, ev, drag)
        draw(ctx)
      },

      pointerUp (ctx, ev) {
        redrawAfterCommit()
        if (pending && !drag) {
          // a click on a shape with no gradient: the default one, across its box
          const p = pending
          pending = null
          svgCanvas.setCursorHint(null)
          const grad = p.onShape ? createGradient(p.el, p.prop, null, null) : null
          const fresh = grad && read(p.el, p.prop, grad)
          if (fresh) {
            svgCanvas.selectOnly([p.el], true)
            target = fresh
            selectedStop = null
          }
          draw(ctx)
          return undefined
        }
        const d = drag
        drag = null
        svgCanvas.setCursorHint(null) // the pointer moves again before it needs a hint
        const t = target
        if (!d || !t) {
          draw(ctx)
          return undefined
        }
        if (!d.moved) {
          // A click: on the bar it adds a stop; on a stop it selects (a second click asks for the colour).
          if (d.part.kind === 'bar' && own(t)) {
            selectedStop = addStop(t.grad, (d.part.t as number))
            reread(t)
          } else if (d.part.kind === 'stop' && ev.event.detail >= 2) {
            const node = d.node as Element
            setTimeout(() => editStopColor(node), 0)
          }
          draw(ctx)
          return undefined
        }
        if (d.pendingDelete && d.node) {
          removeStop(d.node)
          selectedStop = null
          reread(t)
        }
        draw(ctx)
        return undefined
      },

      keyDown (ctx, ev) {
        const t = target
        if (!t || !selectedStop || (ev.key !== 'Delete' && ev.key !== 'Backspace')) return false
        const index = t.model.stops.findIndex((s) => s.node === selectedStop)
        if (index < 0 || t.model.stops.length <= 2) return true
        svgCanvas.transact('Delete gradient stop', () => {
          if (!own(t)) return
          removeStop(ownStops(scope(), t.grad)[index])
        })
        selectedStop = null
        reread(t)
        draw(ctx)
        return true
      },

      cancel () {
        drag = null
        pending = null
        redrawIdle()
      },

      options: () => [{
        id: 'kind',
        type: 'select',
        label: tr('kind'),
        title: tr('kindTitle'),
        value: creating,
        choices: [{ value: 'linear', label: tr('linear') }, { value: 'radial', label: tr('radial') }]
      }, {
        id: 'paint',
        type: 'select',
        label: tr('paint'),
        title: tr('paintTitle'),
        value: target ? target.prop : preferred(),
        choices: [{ value: 'fill', label: tr('fill') }, { value: 'stroke', label: tr('stroke') }]
      }],

      setOption (id, value) {
        if (id === 'kind') {
          creating = value === 'radial' ? 'radial' : 'linear'
          return
        }
        if (id !== 'paint') return
        chosen = value === 'stroke' ? 'stroke' : 'fill'
        selectedStop = null
        redrawIdle()
      }
    })

    svgCanvas.bind('selectedChanged', () => redrawIdle())

    svgCanvas.bind('elementChanged', () => redrawIdle())

    return {
      name: svgEditor.i18next.t(`${name}:name`),

      callback () {
        const title = `${name}:buttons.0.title`
        svgEditor.leftPanel.addTool('tool_gradient', { title })

        // The stops of the selected shape's gradient, as commands (the tool does not have to be active)
        const editStops = (label: string, op: StopOp) => () => {
          const t = selectedTarget()
          if (!t?.el.id) return
          svgCanvas.snapshotHistory.edit(label, (root) => editGradientStops(root, t.el.id, t.prop, op, () => svgCanvas.getNextId()))
          selectedStop = null
          redrawIdle()
        }
        const hasGradient = () => (selectedTarget() ? true : tr('selectGradient'))
        svgEditor.commands.register({
          id: 'gradient_reverse',
          label: `${name}:commands.reverse`,
          group: 'Style',
          pd: true,
          enabled: hasGradient,
          run: editStops('Reverse gradient stops', reverseStopNodes)
        })
        svgEditor.commands.register({
          id: 'gradient_distribute',
          label: `${name}:commands.distribute`,
          group: 'Style',
          pd: true,
          enabled: hasGradient,
          run: editStops('Space gradient stops evenly', distributeStopNodes)
        })
      },
    }
  }
})
