/**
 * @file ext-brush.ts
 *
 * The Brush tool: a freehand stroke drawn with a configurable brush. A stroke is **live**: it keeps its fitted centerline
 * and the brush (kind, nib, tapers, variations) beside the outline it draws, as a width stage of the live stack
 * (`core/brush-model.ts`, `core/taper-stroke.ts`), so it can be re-brushed, resized or released into a plain stroke
 * afterwards. Kinds: calligraphic (a nib swept along the line), scatter (dots along it), bristle (many thin strands)
 * and art (a path brushed with a library art brush, `ext-art-brush`). The controls and up to 5 saved presets are the
 * tool's options bar (`brushOptions.ts`).
 *
 * Pen pressure, tilt and lean reach the tool as `ev.pen` / `ev.samples` (the registry reads them, `core/pen-input.ts`), so a
 * stroke uses every coalesced pointer position and what the pen did at each: angle, roundness and size may follow them. A
 * mouse or finger draws at full width (there is no velocity-based pressure simulation).
 *
 * @license MIT
 */

import { BRUSH_SLOT_COUNT, getBrushSlot, saveBrushSlot, deleteBrushSlot, renameBrushSlot } from '../../customBrushes.ts'
import { createBrushOptions, artBrushOf } from './brushOptions.ts'
import { createSmoother, buildBrushOutline } from '@svgedit/svgcanvas/core/brush-stroke.ts'
import { toSpec, controlsOf, outlineKinds, BRUSH_ATTR } from '@svgedit/svgcanvas/core/brush-model.ts'
import type { BrushPoint } from '@svgedit/svgcanvas/core/brush-model.ts'
import { brushStrokeAttrs } from '@svgedit/svgcanvas/core/taper-stroke.ts'
import { mergeBlob } from '@svgedit/svgcanvas/core/blob-merge.ts'
import { fitFreehand } from '@svgedit/svgcanvas/core/path-fit.ts'
import { createSmoothBrush, isSmoothable } from '@svgedit/svgcanvas/core/smooth-brush.ts'
import { anchorsToD } from '@svgedit/svgcanvas/core/anchor-path.ts'
import { defineFeature } from '../defineFeature.ts'
import type { ToolSample, ToolEvent } from '@svgedit/svgcanvas'

const name = 'brush'

/** The pen's tilt as the brush reads it: 1 upright, 0 lying flat, and the direction it leans (degrees). */
const penPose = (s: ToolSample): { tilt?: number, bearing?: number } => {
  if (s.tiltX === undefined || s.tiltY === undefined) return {}
  const [tx, ty] = [Math.tan((s.tiltX * Math.PI) / 180), Math.tan((s.tiltY * Math.PI) / 180)]
  const lean = (Math.atan(Math.hypot(tx, ty)) * 180) / Math.PI
  return { tilt: 1 - lean / 90, bearing: lean >= 1 ? (Math.atan2(-ty, tx) * 180) / Math.PI : undefined }
}

/** A sample of the stroke: its position and what the pen did there (nothing for a mouse or a finger). */
const pointOf = (s: ToolSample): BrushPoint => ({ x: s.rawX, y: s.rawY, pressure: s.pressure, ...penPose(s) })

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $req } = svgCanvas
    let element: Element | null = null
    let points: BrushPoint[] = []
    let smoother: ReturnType<typeof createSmoother> | null = null
    /** the noise seed of the stroke being drawn: its random variation, scatter and bristles are the same on release */
    let seed = 1

    // Alt at the press turns the Brush and the Blob Brush into the Smooth brush over the selected paths (as the Pencil does;
    // the "Alt smooths" preference and the Smooth tool's radius, tolerance and smoothness are shared).
    const pref = (key: string): unknown => svgEditor.configObj.pref(key)
    const prefNumber = (key: string, fallback: number, min: number, max: number): number => {
      const v = parseFloat(String(pref(key)))
      return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
    }
    const smoothBrush = createSmoothBrush(
      () => prefNumber('smooth_radius', 18, 1, 200),
      () => prefNumber('smooth_tolerance', 2.5, 0.5, 20),
      () => prefNumber('smooth_smoothness', 50, 0, 100)
    )
    let smoothLast: { x: number, y: number } | null = null
    /** Start smoothing if Alt is held and the selection has paths the brush can rewrite; returns whether it did. */
    const beginAltSmooth = (ev: ToolEvent): boolean => {
      if (!ev.mods.alt || String(pref('pencil_alt_smooth')) === 'false') return false
      const targets = svgCanvas.getSelectedElements().filter(isSmoothable)
      if (!targets.length) return false
      smoothBrush.begin(targets)
      smoothLast = { x: ev.screenX, y: ev.screenY }
      smoothBrush.step(smoothLast, smoothLast)
      return true
    }
    const moveAltSmooth = (ev: ToolEvent): void => {
      const here = { x: ev.screenX, y: ev.screenY }
      if (smoothLast) smoothBrush.step(smoothLast, here)
      smoothLast = here
    }
    const endAltSmooth = (ev: ToolEvent): 'cancel' | undefined => {
      if (smoothLast) smoothBrush.step(smoothLast, { x: ev.screenX, y: ev.screenY })
      const touched = smoothBrush.touched()
      smoothBrush.end()
      smoothLast = null
      if (!touched.length) return 'cancel'
      const selected = svgCanvas.getSelectedElements()
      for (const el of touched) if (selected.includes(el)) svgCanvas.selectorManager.requestSelector(el).resize()
      return undefined
    }
    const dropAltSmooth = (): void => {
      smoothBrush.end()
      smoothLast = null
    }

    const params = () => svgCanvas.getBrushParams() as unknown as Record<string, unknown>
    const kind = (): string => String(params().kind ?? 'calligraphic')
    const paint = (): string => {
      const c = svgCanvas.currentPaint.use('stroke')
      return c && c !== 'none' ? String(c) : '#000000'
    }

    /** The outline of the stroke so far (a plain line for the art kind, which is brushed when it ends). */
    const previewD = (): string => {
      if (kind() === 'art') return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ')
      const spec = { ...toSpec(params()), seed }
      if (spec.kind === 'calligraphic' || points.length < 2) return buildBrushOutline(points, spec)
      return outlineKinds[spec.kind](points, spec)
    }
    const redraw = () => {
      element?.setAttribute('d', previewD())
    }

    const hasStrokes = (): boolean => svgCanvas.getSelectedElements().some((el) => Boolean(el) && el.hasAttribute(BRUSH_ATTR))
    /** The live brush's settings as the spec fields a stroke keeps (`toSpec` of the tool's own, minus the seed: a stroke keeps its). */
    const applyToSelected = (): void => {
      if (kind() === 'art') return // `toSpec` has no art kind: it would turn the strokes calligraphic
      const spec: Partial<ReturnType<typeof toSpec>> = toSpec(params())
      delete spec.seed
      svgCanvas.setBrushSpec(spec)
    }

    const brushOptions = createBrushOptions({
      slotCount: BRUSH_SLOT_COUNT,
      getParams: () => ({ ...params() }),
      setParams: (p) => svgCanvas.setBrushParams(p),
      getSlot: getBrushSlot,
      saveSlot: saveBrushSlot,
      deleteSlot: deleteBrushSlot,
      renameSlot: renameBrushSlot,
      askName: (i, current) => window.sePrompt(`Name for brush ${i + 1}`, current, {}, svgEditor.$container),
      artChoices: () => svgCanvas.getArtBrushLibrary().map((b) => ({ value: b.id, label: b.name })),
      canApply: () => kind() !== 'art' && hasStrokes(),
      apply: applyToSelected
    })

    /** Press (or move) samples through the smoother into the stroke's points. */
    const take = (samples: ToolSample[]) => {
      for (const s of samples) points.push(smoother!.push(pointOf(s)))
    }

    // The brush as a registered tool: one undo step per stroke, rolled back on Escape or a tool switch.
    svgCanvas.registerTool({
      id: 'brush',
      undoLabel: 'Brush stroke',
      ...brushOptions,
      keepOpacity: true, // the stroke carries the brush's own opacity, not the shape style's
      pointerDown (ctx, ev) {
        if (beginAltSmooth(ev)) return
        smoother = createSmoother(Number(params().smoothness))
        seed = 1 + Math.floor(Math.random() * 9998)
        points = []
        take(ev.samples.slice(-1))
        const art = kind() === 'art'
        // a loose element shown in the tool overlay; the registry makes it through the model when the stroke ends
        element = svgCanvas.buildElementFromJson({
          element: 'path',
          attr: {
            id: svgCanvas.getNextId(),
            d: '',
            // an outline is a closed filled shape: the stroke colour is its fill; the art kind previews a plain line
            fill: art ? 'none' : paint(),
            'fill-rule': 'nonzero',
            stroke: art ? paint() : 'none',
            'stroke-width': art ? 2 : 0,
            opacity: Number(params().opacity),
            style: 'pointer-events:none'
          }
        })
        if (element) ctx.addOverlay(element, 'drawing')
        redraw()
      },
      pointerMove (_ctx, ev) {
        if (smoothLast) return moveAltSmooth(ev)
        if (!element) return
        take(ev.samples)
        redraw()
      },
      pointerUp (_ctx, ev) {
        if (smoothLast) return endAltSmooth(ev)
        if (!element) return 'cancel'
        take(ev.samples)
        const spec = { ...toSpec(params()), seed }
        const opacity = Number(params().opacity)
        const pts = points
        const preview = previewD()
        element = null
        points = []
        smoother = null

        const moved = pts.length > 1 && pts.some((p) => Math.hypot(p.x - pts[0].x, p.y - pts[0].y) > 1e-3)
        // the centerline: the stroke fitted to as few cubics as stay within a fraction of the brush's width
        const fitted = moved ? fitFreehand(pts, Math.min(2.5, Math.max(0.4, spec.size * 0.1))) : null
        const centerline = fitted && fitted.anchors.length >= 2 ? anchorsToD([fitted]) : null

        if (kind() === 'art') {
          if (!centerline) return 'cancel'
          // the brush's own colour and opacity, as the preview shows them (no library brush leaves a visible plain stroke)
          const el = svgCanvas.insertElementFromJson({ element: 'path', curStyles: true, attr: { d: centerline, fill: 'none', stroke: paint(), opacity } })
          const id = artBrushOf(params().artBrush, svgCanvas.getArtBrushLibrary().map((b) => ({ value: b.id })))
          if (!el) return 'cancel'
          svgCanvas.selectOnly([el], true)
          const [brushed] = id ? svgCanvas.applyArtBrush(id) : []
          return { created: brushed ?? el }
        }

        const live = centerline ? brushStrokeAttrs(centerline, spec, controlsOf(pts), paint()) : null
        // a tap, or a stroke with nothing to fit, is just the nib's footprint
        const attr = live ?? { d: preview, fill: paint(), stroke: 'none', 'fill-rule': 'nonzero' }
        if (!attr.d) return 'cancel'
        return { create: { element: 'path', attr: { ...attr, opacity } } }
      },
      cancel () {
        dropAltSmooth()
        element = null
        points = []
        smoother = null
      }
    })

    // ---- the Blob Brush: a nib swept into a plain filled shape that merges into the shapes it overlaps ----
    const blob = { size: 20, angle: 0, roundness: 100, pressure: true, onlySelected: false }
    let blobEl: Element | null = null
    let blobPts: BrushPoint[] = []
    const blobSpec = () => toSpec({
      thickness: blob.size, angle: blob.angle, roundness: blob.roundness, taperStart: 0, taperEnd: 0, sizeMode: blob.pressure ? 'pressure' : 'fixed', sizeAmount: 65
    })
    const blobD = () => buildBrushOutline(blobPts, blobSpec())
    svgCanvas.registerTool({
      id: 'blobbrush',
      undoLabel: 'Blob brush',
      keepOpacity: true,
      options: () => [
        { id: 'size', type: 'number', label: 'Size', value: blob.size, min: 1, max: 200, step: 1, rank: 9 },
        { id: 'pressure', type: 'checkbox', label: 'Pressure', title: 'The pen\'s pressure sets the width', value: blob.pressure, rank: 5 },
        { id: 'onlySelected', type: 'checkbox', label: 'Merge selected only', title: 'Merge only into the selected shapes, not every shape it overlaps', value: blob.onlySelected, rank: 4 },
        { id: 'angle', type: 'number', label: 'Angle', value: blob.angle, min: 0, max: 180, step: 5, detail: true },
        { id: 'roundness', type: 'number', label: 'Round', value: blob.roundness, min: 0, max: 100, step: 5, detail: true }
      ],
      setOption (id, value) {
        if (id === 'pressure' || id === 'onlySelected') blob[id] = Boolean(value)
        else if (id === 'size' || id === 'angle' || id === 'roundness') {
          const n = Number(value)
          if (Number.isFinite(n)) blob[id] = n
        }
      },
      pointerDown (ctx, ev) {
        if (beginAltSmooth(ev)) return
        blobPts = [pointOf(ev.samples[ev.samples.length - 1])]
        blobEl = svgCanvas.buildElementFromJson({
          element: 'path',
          attr: { id: svgCanvas.getNextId(), d: '', fill: paint(), 'fill-rule': 'nonzero', stroke: 'none', style: 'pointer-events:none' }
        })
        if (blobEl) ctx.addOverlay(blobEl, 'drawing')
        blobEl?.setAttribute('d', blobD())
      },
      pointerMove (_ctx, ev) {
        if (smoothLast) return moveAltSmooth(ev)
        if (!blobEl) return
        blobPts.push(...ev.samples.map(pointOf))
        blobEl.setAttribute('d', blobD())
      },
      pointerUp (_ctx, ev) {
        if (smoothLast) return endAltSmooth(ev)
        if (!blobEl) return 'cancel'
        blobPts.push(...ev.samples.map(pointOf))
        const d = blobD()
        blobEl = null
        blobPts = []
        if (!d) return 'cancel'
        const el = svgCanvas.insertElementFromJson({ element: 'path', attr: { d, fill: paint(), stroke: 'none', 'fill-rule': 'nonzero' } })
        if (!el) return 'cancel'
        const held = mergeBlob(svgCanvas, el, blob.onlySelected)
        if (held === el) return { created: el }
        // a shape that grew is not a new one (no default style, no fresh opacity): only hand it over as a new shape is
        if (svgCanvas.getCurConfig().selectNew && !svgCanvas.getToolLocked()) {
          if (!ev.mods.alt) svgCanvas.setMode('select')
          svgCanvas.selectOnly([held], true)
        }
        svgCanvas.call('changed', [held])
      },
      cancel () {
        dropAltSmooth()
        blobEl = null
        blobPts = []
      }
    })

    return {
      name,
      callback () {
        svgEditor.leftPanel.addTool('tool_brush', { title: 'Brush' })
        svgEditor.leftPanel.addTool('tool_blobbrush', { title: 'Blob Brush' })
        $req('tool_blobbrush').addEventListener('dblclick', () => svgEditor.leftPanel.lockTool($req('tool_blobbrush')))
        // Double-click to lock, matching the other drawing tools (LeftPanel.js's
        // `lockable` list) — added dynamically here since #tool_brush doesn't
        // exist yet when LeftPanel.js wires up its own static lockable buttons.
        $req('tool_brush').addEventListener('dblclick', () => svgEditor.leftPanel.lockTool($req('tool_brush')))

        const needStrokes = () => (hasStrokes() ? true : 'Select a brush stroke')
        svgEditor.commands.register({
          id: 'brush_stroke_apply',
          label: 'Brush: apply the current brush to the selected strokes',
          group: 'Tools',
          pd: true,
          enabled: () => (kind() === 'art' ? 'The art brush cannot be put on a brush stroke' : needStrokes()),
          run: applyToSelected
        })
        svgEditor.commands.register({
          id: 'brush_stroke_release',
          label: 'Brush: release the selected strokes into plain strokes',
          group: 'Tools',
          pd: true,
          enabled: needStrokes,
          run: () => { svgCanvas.removeTaperStroke() }
        })
      }
    }
  }
})
