/**
 * Resize mode (`resize`) mouse handlers, extracted from the `resize` case of
 * `event.js`'s mouseDown/mouseMove switches. Covers both single-element
 * resize and the multi-element group scale (`resizeGroup`).
 *
 * Note: the `resize` mouseUp case is NOT here — it is two lines (hide the
 * rubber box, switch to 'select' mode) that intentionally fall through into
 * the large shared 'select' mouseUp body in `event.js`, so it's extracted
 * together with that body in `event-select.js`.
 *
 * A resize is a gesture on the gesture session (core/gesture-session.ts, roadmap R9): the press begins it, with its state
 * (`ResizeState`) on it and one transaction for its undo step; `event.ts` commits it after the shared release body; Escape,
 * a mode switch, a new press, a lost focus or a context menu roll it back, and the state goes with it.
 * @module event-resize
 * @license MIT
 */
import { requireBBox } from './bbox-utils.ts'
import { consolidateRotationFirst, getRotationAngle } from './dom-utils.ts'
import { getMatrixToContent, hasMatrixTransform, getTransformList, transformBox, transformListToTransform, matrixMultiply } from './math.ts'
import { proportionalScale, hasFeatureData } from './placement.ts'
import { bakeInScratch } from './scratch-bake.ts'
import { showStandIns } from './preview-stand-in.ts'
import { toCurrentGroupLocalDelta } from './event-group-context.ts'
import { isDrag } from './pointer-intent.ts'
import { boxToContent } from './snap-targets.ts'
import type { Box } from './snap-targets.ts'
import {
  isAreaText, getAreaBox, getWrapHeight, setAreaBox, TEXT_LINE_HEIGHT
} from './text-rows.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { BBox } from '../svgcanvas.ts'
import type { BBoxObject } from './bbox-utils.ts'
import type { Gesture } from './gesture-session.ts'
import type { DragEntry } from './model-commands.ts'

/** What a resize keeps from its press to its release. */
export interface ResizeState {
  /** the elements being resized */
  elems: Element[]
  /** the box a selection of several scales: their painted box at the press */
  initBox: BBoxObject
  /** a selection of several scales as one: each element's matrix at the press */
  groupStart: Map<Element, SVGMatrix> | null
  /** the first movement has happened: the dummy transforms are in, or the model plan is decided */
  begun: boolean
  /**
   * the box of one element whose own geometry is not what the scale runs on: a `<text>` or `<use>`, a shape shown through
   * the model, or one that keeps a matrix (its box through that matrix). Null: the element's geometry box.
   */
  startBox: BBox | null
  /** an area text: its box resizes, its type keeps its size */
  area: { elem: Element, box: BBox, fixedHeight: boolean, anchor: string } | null
  /** a resize shown through the model (core/model-commands.ts `dragPlan`): what each element's transform amounts to */
  plan: Map<Element, DragEntry> | null
  /** a group resize: each element's transform at the press, which the release bakes from */
  startTransforms: Map<Element, string> | null
  /**
   * the press has become a drag (core/pointer-intent.ts): before, nothing is set up, and the release bakes nothing (a press on
   * a grip that wobbled once left its working `translate scale(1 1) translate` in the drawing)
   */
  dragging: boolean
  /** takes down the stand-ins that show a feature shape as the release will write it */
  clearBaked?: (() => void) | null
  /** what smart snapping needs of the box being scaled (null: a turned or skewed shape, a transformed group, is not snapped) */
  snapFrame: ScaleSnapFrame | null
}

/**
 * The box a resize scales, in content space, and how far the painted box (stroke) reaches past it on each side. `fixed`: the
 * stroke keeps its width while the geometry scales (a shape shown through the model), else it scales with it.
 */
interface ScaleSnapFrame { box: Box, margin: { l: number, t: number, r: number, b: number }, fixed: boolean }

const KIND = 'resize'

/** Paint servers and silhouettes a bake could copy into `<defs>`: the preview's copy goes without them and keeps the element's. */
const NOT_PREVIEWED = ['fill', 'stroke', 'clip-path', 'mask', 'filter']

/**
 * A feature (live effect, corner radius…) is computed on the geometry and keeps its sizes, so a scaled shape is not the
 * scaled picture: show each one as the release will write it. VectorCraft previews a drag by running the command itself
 * (crates/tools/src/select.rs), with effects computed on the result.
 */
const showBaked = (svgCanvas: SvgCanvas, state: ResizeState): void => {
  state.clearBaked?.()
  const entries: Array<[Element, Record<string, string | null>]> = []
  for (const el of state.elems) {
    if (!el.isConnected || !hasFeatureData(el)) continue
    const changes = bakeInScratch(svgCanvas, el, NOT_PREVIEWED)
    if (changes?.d) entries.push([el, changes])
  }
  state.clearBaked = entries.length ? showStandIns(svgCanvas.interactionStyle, 'resize-baked', entries, () => {}) : null
}

interface DownContext { x: number, y: number, selectedElements: Element[], mouseTarget: Element }
interface MoveContext { selected: Element, x: number, y: number, svgRoot: SVGSVGElement, selectedElements: Element[] }

/** The snap frame of a group scale: the selection's box, in content space when its parent adds no transform. */
const groupSnapFrame = (elems: Element[], initBox: BBoxObject): ScaleSnapFrame | null => {
  const parent = elems[0]?.parentElement
  const m = parent ? getMatrixToContent(parent) : null
  if (m && !(m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0)) return null
  return { box: { x: initBox.x, y: initBox.y, width: initBox.width, height: initBox.height }, margin: { l: 0, t: 0, r: 0, b: 0 }, fixed: false }
}

/**
 * The snap frame of one shape: its geometry's box in content space, and the stroke's reach beyond it, read off the selection
 * box. A turned or skewed shape (or one under a turned group) scales along axes that are not the page's: it is not snapped.
 */
const singleSnapFrame = (elem: Element, selectionBox: BBoxObject): ScaleSnapFrame | null => {
  if (getRotationAngle(elem)) return null
  const parent = elem.parentElement
  const own = transformListToTransform(getTransformList(elem)).matrix
  const m = parent ? matrixMultiply(getMatrixToContent(parent), own) : own
  if (Math.abs(m.b) > 1e-9 || Math.abs(m.c) > 1e-9 || m.a <= 0 || m.d <= 0) return null
  const local = requireBBox(elem)
  const geo = transformBox(local.x, local.y, local.width, local.height, m).aabox
  // the selection box is in the parent's space (a moved group being edited): the reach is between two content boxes
  const outer = boxToContent(selectionBox, parent ? getMatrixToContent(parent) : null)
  const reach = (v: number): number => Math.max(0, v)
  return {
    box: { x: geo.x, y: geo.y, width: geo.width, height: geo.height },
    margin: {
      l: reach(geo.x - outer.x),
      t: reach(geo.y - outer.y),
      r: reach(outer.x + outer.width - (geo.x + geo.width)),
      b: reach(outer.y + outer.height - (geo.y + geo.height))
    },
    fixed: false
  }
}

/** A scale's snapping: the factors the pointer asks for, moved to land the box's moving edges on targets (core/snap.ts). */
const snapFactors = (svgCanvas: SvgCanvas, state: ResizeState, mode: string, sx: number, sy: number, proportional: boolean): { sx: number, sy: number } => {
  const frame = state.snapFrame
  if (!frame) return { sx, sy }
  const { box, margin, fixed } = frame
  const west = mode.includes('w')
  const north = mode.includes('n')
  // the pivot is the corner / side opposite the grip, as the scale itself takes it
  const px = box.x + (west ? box.width : 0)
  const py = box.y + (north ? box.height : 0)
  const grow = (s: number): number => (fixed ? 1 : s) // a margin that scales with the shape or stays
  const edgesX: Array<(s: number) => number> = []
  const edgesY: Array<(s: number) => number> = []
  if (/[ew]/.test(mode) || proportional) edgesX.push(west ? (s) => px - box.width * s - margin.l * grow(s) : (s) => px + box.width * s + margin.r * grow(s))
  if (/[ns]/.test(mode) || proportional) edgesY.push(north ? (s) => py - box.height * s - margin.t * grow(s) : (s) => py + box.height * s + margin.b * grow(s))
  if (!edgesX.length && !edgesY.length) return { sx, sy }
  const boxAt = (fx: number, fy: number): Box => {
    const w = box.width * fx
    const h = box.height * fy
    return { x: west ? px - w : px, y: north ? py - h : py, width: w, height: h }
  }
  const snapped = svgCanvas.snap.scale({ sx, sy, edgesX, edgesY, proportional, boxAt }, { exclude: state.elems })
  // a snap must not turn the scale over or collapse it
  return { sx: snapped.sx > 0.001 ? snapped.sx : sx, sy: snapped.sy > 0.001 ? snapped.sy : sy }
}

/** The factor that leaves a text one unit tall: a drag past the anchor does not turn it over or make it vanish. */
const smallestTextScale = (el: Element): number => 1 / (parseFloat(getComputedStyle(el).fontSize) || 16)

/** The box a `<text>` or `<use>` resize scales: its own box as what follows its rotate() places it. */
const anchoredBox = (entry: DragEntry): BBox => {
  const { box } = entry.anchored as NonNullable<DragEntry['anchored']>
  const [a, b, c, d, e, f] = entry.matrix ?? [entry.a, 0, 0, entry.d, entry.e, entry.f]
  return transformBox(box.x, box.y, box.width, box.height, { a, b, c, d, e, f } as SVGMatrix).aabox as BBox
}

/**
 * Group scale for a multi-element selection. Scales every selected element by
 * the SAME factors about a common pivot (the corner/edge opposite the dragged
 * grip), so the relative layout is preserved. Like a single shape, each axis
 * follows its own grip (a side grip changes only that side), and Shift keeps
 * the proportions. `x`,`y` are the current pointer position in content/user coords.
 */
const resizeGroup = (svgCanvas: SvgCanvas, state: ResizeState, x: number, y: number, proportional: boolean): void => {
  const svgRoot = svgCanvas.getSvgRoot()
  const initb = state.initBox
  const bx = initb.x; const by = initb.y; const bw = initb.width; const bh = initb.height
  const mode = svgCanvas.getCurrentResizeMode()

  let dx = x - svgCanvas.getStartX()
  let dy = y - svgCanvas.getStartY()
  if (svgCanvas.getCurConfig().gridSnapping) {
    dx = svgCanvas.snapToGrid(dx)
    dy = svgCanvas.snapToGrid(dy)
  }
  // ignore movement on an axis we are not stretching
  if (!mode.includes('n') && !mode.includes('s')) { dy = 0 }
  if (!mode.includes('e') && !mode.includes('w')) { dx = 0 }

  let sy = bh ? (bh + dy) / bh : 1
  let sx = bw ? (bw + dx) / bw : 1
  if (mode.includes('n')) { sy = bh ? (bh - dy) / bh : 1 }
  if (mode.includes('w')) { sx = bw ? (bw - dx) / bw : 1 }

  // Shift, or a text in the selection (letters are not stretched): one factor for both axes, how far the pointer went along
  // the box's diagonal
  const texts = state.elems.filter((el) => el.localName === 'text')
  proportional ||= texts.length > 0
  if (proportional) {
    sx = sy = proportionalScale(sx, sy, bw, bh, /[ns]/.test(mode) && /[ew]/.test(mode))
  }
  ;({ sx, sy } = snapFactors(svgCanvas, state, mode, sx, sy, proportional))
  if (texts.length) sx = sy = Math.max(sx, ...texts.map(smallestTextScale))

  // pivot = the fixed corner/edge opposite the dragged grip
  const ax = bx + (mode.includes('w') ? bw : 0)
  const ay = by + (mode.includes('n') ? bh : 0)

  // group matrix T(ax,ay) · S(sx,sy) · T(-ax,-ay)
  const gm = svgRoot.createSVGMatrix().translate(ax, ay).scaleNonUniform(sx, sy).translate(-ax, -ay)

  const starts = state.groupStart as Map<Element, SVGMatrix>
  // Shapes that can take the scale in their own coordinates are shown by the renderer (the model states each size)
  if (!state.begun) {
    state.plan = svgCanvas.dragPlan([...starts.keys()])
    state.begun = true
  }
  const plan = state.plan
  if (plan) {
    svgCanvas.previewAfter(plan, { a: sx, d: sy, e: ax - sx * ax, f: ay - sy * ay })
    svgCanvas.selectorManager.resizeSelectors([...starts.keys()])
  }
  starts.forEach((startMatrix, elem) => {
    if (plan) return
    const newM = matrixMultiply(gm, startMatrix)
    const tlist = getTransformList(elem) as SVGTransformList
    while (tlist.numberOfItems > 0) { tlist.removeItem(0) }
    const t = svgRoot.createSVGTransform()
    t.setMatrix(newM)
    tlist.appendItem(t)
    svgCanvas.selectorManager.requestSelector(elem).resize()
  })

  showBaked(svgCanvas, state)

  // redraw the group box scaled about the same pivot
  svgCanvas.selectorManager.showGroupSelector({
    x: ax + (bx - ax) * sx,
    y: ay + (by - ay) * sy,
    width: bw * sx,
    height: bh * sy
  })
  svgCanvas.call('transition', svgCanvas.getSelectedElements())
}

/**
 * Resize an area text by its box: the grips move the box's edges, the type keeps its size and
 * the rows wrap again to the new width. The whole drag is the resize gesture's one undo step.
 */
const resizeAreaText = (svgCanvas: SvgCanvas, state: NonNullable<ResizeState['area']>, x: number, y: number): void => {
  const { elem, box } = state
  const mode = svgCanvas.getCurrentResizeMode()
  const size = parseFloat(elem.getAttribute('font-size') ?? '') || 16
  let dx = x - svgCanvas.getStartX()
  let dy = y - svgCanvas.getStartY()
  if (svgCanvas.getCurConfig().gridSnapping) {
    dx = svgCanvas.snapToGrid(dx)
    dy = svgCanvas.snapToGrid(dy)
  }
  let left = box.x
  let top = box.y
  let right = box.x + box.width
  let bottom = box.y + box.height
  const minWidth = size
  const minHeight = size * TEXT_LINE_HEIGHT
  if (mode.includes('e')) { right = Math.max(right + dx, left + minWidth) }
  if (mode.includes('w')) { left = Math.min(left + dx, right - minWidth) }
  if (mode.includes('s')) { bottom = Math.max(bottom + dy, top + minHeight) }
  if (mode.includes('n')) { top = Math.min(top + dy, bottom - minHeight) }
  // A box that grew with its text keeps doing so unless a top or bottom grip fixes its height.
  const height = state.fixedHeight || mode.includes('n') || mode.includes('s') ? bottom - top : 0
  setAreaBox(elem, { x: left, y: top, width: right - left, height }, state.anchor, size)
  svgCanvas.selectorManager.requestSelector(elem).resize()
  svgCanvas.call('transition', [elem])
}

/**
 * Reentrant init: each SvgCanvas instance gets its own copy of these
 * handlers, closed over its own `svgCanvas`.
 */
export const init = (canvas: SvgCanvas): {
  down: (evt: MouseEvent, ctx: DownContext) => void
  move: (evt: MouseEvent, ctx: MoveContext) => void
  /** The resize in progress, or null. */
  current: () => Gesture<ResizeState> | null
} => {
  const svgCanvas = canvas

  const current = (): Gesture<ResizeState> | null => {
    const g = svgCanvas.activeGesture()
    return g?.kind === KIND ? g as Gesture<ResizeState> : null
  }

  const down = (_evt: MouseEvent, ctx: DownContext): void => {
    const { x, y, selectedElements, mouseTarget } = ctx
    const tlist = getTransformList(mouseTarget)
    if (!tlist) { return }
    svgCanvas.setStartX(x)
    svgCanvas.setStartY(y)
    const elems = selectedElements.filter(Boolean)
    // The dummy translate/scale/translate transforms are only needed once a drag actually starts (`begun`, see move()):
    // a click on a resize grip without a drag leaves the element untouched.
    const state: ResizeState = { elems, initBox: { x: 0, y: 0, width: 0, height: 0 }, groupStart: null, begun: false, startBox: null, area: null, plan: null, startTransforms: null, dragging: false, snapFrame: null }
    if (elems.length > 1) {
      // multi-selection: per-element start matrices and the union bbox; a move applies one group-scale matrix to each
      state.initBox = svgCanvas.getStrokedBBoxDefaultVisible(elems) ?? state.initBox // detached selection: an empty box
      state.groupStart = new Map(elems.map((elem) => [elem, transformListToTransform(getTransformList(elem)).matrix]))
      // the shared release body (event-select.ts) bakes from these
      state.startTransforms = new Map(elems.map((elem) => [elem, elem.getAttribute('transform') || '']))
      state.snapFrame = groupSnapFrame(elems, state.initBox)
    } else {
      // an area text keeps its type and changes its box (rotated or transformed ones scale like any text)
      const [only] = elems
      if (only && isAreaText(only) && !getTransformList(only)?.numberOfItems) {
        state.area = { elem: only, box: getAreaBox(only), fixedHeight: getWrapHeight(only) > 0, anchor: only.getAttribute('text-anchor') ?? 'start' }
      } else if (only) {
        state.snapFrame = singleSnapFrame(only, svgCanvas.getStrokedBBoxDefaultVisible([only]) as BBoxObject) // not the selector's outline: it sits half a stroke off
      }
    }
    svgCanvas.beginGesture<ResizeState>(KIND, {
      state,
      label: state.area ? 'Resize text box' : 'position',
      onCancel: () => {
        state.clearBaked?.()
        svgCanvas.showSnapOverlay?.(null)
        svgCanvas.snap.end()
        svgCanvas.stretch.cancel()
        svgCanvas.dragLiveResizeBox = undefined
        svgCanvas.setStarted(false)
        svgCanvas.setCurrentMode('select')
        svgCanvas.selectorManager.resizeSelectors(elems)
        svgCanvas.updateGroupSelector()
      }
    })
    svgCanvas.setStarted(true)
  }

  const move = (evt: MouseEvent, ctx: MoveContext): void => {
    const gesture = current()
    if (!gesture) return
    const { state } = gesture
    const { selected, svgRoot, selectedElements } = ctx
    let { x, y } = ctx
    if (!state.dragging) {
      const zoom = svgCanvas.getZoom()
      state.dragging = isDrag((x - svgCanvas.getStartX()) * zoom, (y - svgCanvas.getStartY()) * zoom)
      if (!state.dragging) return
    }
    // inside an entered group that scales or turns, the pointer's travel is taken into the group's units
    const travel = toCurrentGroupLocalDelta(svgCanvas, x - svgCanvas.getStartX(), y - svgCanvas.getStartY())
    x = svgCanvas.getStartX() + travel.dx
    y = svgCanvas.getStartY() + travel.dy
    // Alt at the first movement: stretch the group's middle, its ends keep their shape (core/stretch.ts)
    if (!svgCanvas.stretch.isActive() && evt.altKey && !state.begun && svgCanvas.stretch.isEligible(selectedElements)) {
      svgCanvas.stretch.begin(selectedElements, svgCanvas.getCurrentResizeMode())
      gesture.relabel('Stretch')
    }
    if (svgCanvas.stretch.isActive()) {
      let dx = x - svgCanvas.getStartX()
      let dy = y - svgCanvas.getStartY()
      if (svgCanvas.getCurConfig().gridSnapping) {
        dx = svgCanvas.snapToGrid(dx)
        dy = svgCanvas.snapToGrid(dy)
      }
      svgCanvas.stretch.preview(dx, dy)
      return
    }
    // multi-selection: one scale about the selection's box
    if (state.groupStart) {
      resizeGroup(svgCanvas, state, x, y, evt.shiftKey)
      return
    }
    if (state.area) {
      resizeAreaText(svgCanvas, state.area, x, y)
      return
    }
    // we track the resize bounding box and translate/scale the selected element
    // while the mouse is down, when mouse goes up, we use this to recalculate
    // the shape's coordinates
    // where the resize begins (not at the press: roadmap R12), the list is folded to `rotate() matrix()`: the working
    // transforms go between the two, in the element's own axes
    const anchored = selected.localName === 'text' || selected.localName === 'use'
    if (!state.begun) {
      consolidateRotationFirst(selected)
      // a turn folded into a lone matrix is restated first, so the scale runs along the text's own axes
      if (anchored) svgCanvas.restateTurnFirst(selected)
    }
    const tlist = getTransformList(selected)
    if (!tlist) { return }
    const hasMatrix = hasMatrixTransform(tlist)

    // Insert the three dummy transforms (translate/scale/translate) on the
    // first actual movement of the drag, not on mousedown — a click on a
    // resize grip without any drag must leave the element untouched.
    if (!state.begun) {
      const pos = getRotationAngle(selected) ? 1 : 0
      // A plain shape is resized in front of the renderer: the model shows each size, the element gets no dummy transforms
      const turnable = ['rect', 'ellipse', 'circle', 'image', 'foreignObject', 'line', 'polyline', 'polygon', 'path'].includes(selected.tagName)
      state.plan = anchored || (!hasMatrix && (!pos || turnable)) ? svgCanvas.dragPlan([selected], Boolean(pos)) : null
      // (a clipped shape's entry is a matrix to move, not a geometry to scale: it resizes the old way)
      const entry = state.plan?.get(selected)
      if (entry?.matrix && !entry.anchored) state.plan = null
      state.startBox = !state.plan ? null : entry?.anchored ? anchoredBox(entry) : requireBBox(selected)
      // The working transforms of a shape that keeps a matrix go in front of it, so they scale its box as that matrix places
      // it (under the rotate()). Measured from the element: a selector's outline is padded, in content space, and the first
      // of the pool may be another element's.
      if (!state.plan && hasMatrix) {
        const local = requireBBox(selected)
        const { matrix } = transformListToTransform(tlist, pos, tlist.numberOfItems - 1)
        state.startBox = transformBox(local.x, local.y, local.width, local.height, matrix).aabox as BBox
      }
      if (state.snapFrame) state.snapFrame.fixed = Boolean(state.plan) && !anchored
      if (state.plan) {
        // nothing to insert
      } else if (hasMatrix) {
        tlist.insertItemBefore(svgRoot.createSVGTransform(), pos)
        tlist.insertItemBefore(svgRoot.createSVGTransform(), pos)
        tlist.insertItemBefore(svgRoot.createSVGTransform(), pos)
      } else {
        tlist.appendItem(svgRoot.createSVGTransform())
        tlist.appendItem(svgRoot.createSVGTransform())
        tlist.appendItem(svgRoot.createSVGTransform())
      }
      state.begun = true
    }
    const box = state.startBox ?? requireBBox(selected)
    const { x: left, y: top, width, height } = box
    let dx = (x - svgCanvas.getStartX())
    let dy = (y - svgCanvas.getStartY())

    if (svgCanvas.getCurConfig().gridSnapping) {
      dx = svgCanvas.snapToGrid(dx)
      dy = svgCanvas.snapToGrid(dy)
    }

    // if rotated, adjust the dx,dy values
    const angle = getRotationAngle(selected)
    if (angle) {
      const r = Math.sqrt(dx * dx + dy * dy)
      const theta = Math.atan2(dy, dx) - angle * Math.PI / 180.0
      dx = r * Math.cos(theta)
      dy = r * Math.sin(theta)
    }

    // if not stretching in y direction, set dy to 0
    // if not stretching in x direction, set dx to 0
    if (!svgCanvas.getCurrentResizeMode().includes('n') && !svgCanvas.getCurrentResizeMode().includes('s')) {
      dy = 0
    }
    if (!svgCanvas.getCurrentResizeMode().includes('e') && !svgCanvas.getCurrentResizeMode().includes('w')) {
      dx = 0
    }

    let // ts = null,
      tx = 0; let ty = 0
    let sy = height ? (height + dy) / height : 1
    let sx = width ? (width + dx) / width : 1
    // if we are dragging on the north side, then adjust the scale factor and ty
    if (svgCanvas.getCurrentResizeMode().includes('n')) {
      sy = height ? (height - dy) / height : 1
      ty = height
    }

    // if we dragging on the east side, then adjust the scale factor and tx
    if (svgCanvas.getCurrentResizeMode().includes('w')) {
      sx = width ? (width - dx) / width : 1
      tx = width
    }

    // update the transform list with translate,scale,translate
    const translateOrigin = svgRoot.createSVGTransform()
    const scale = svgRoot.createSVGTransform()
    const translateBack = svgRoot.createSVGTransform()

    translateOrigin.setTranslate(-(left + tx), -(top + ty))
    // A text always keeps its proportions (letters are not stretched). Images do by default and relax when shift pressed
    const maintainAspectRatio = selected.tagName === 'text' || (selected.tagName === 'image' ? !evt.shiftKey : evt.shiftKey)
    if (maintainAspectRatio) {
      const mode = svgCanvas.getCurrentResizeMode()
      sx = sy = proportionalScale(sx, sy, width, height, /[ns]/.test(mode) && /[ew]/.test(mode))
    }
    ;({ sx, sy } = snapFactors(svgCanvas, state, svgCanvas.getCurrentResizeMode(), sx, sy, maintainAspectRatio))
    if (selected.tagName === 'text') sx = sy = Math.max(sx, smallestTextScale(selected))
    scale.setScale(sx, sy)

    translateBack.setTranslate(left + tx, top + ty)
    const plan = state.plan
    if (plan) {
      const px = left + tx
      const py = top + ty
      const scaleMap = { a: sx, d: sy, e: px - sx * px, f: py - sy * py }
      if (plan.get(selected)?.rot && !anchored) svgCanvas.previewTurnedScale(plan, scaleMap)
      else svgCanvas.previewScale(plan, scaleMap)
      svgCanvas.selectorManager.requestSelector(selected).resize()
      svgCanvas.dragLiveResizeBox = undefined // the attributes show the size already
      svgCanvas.call('transition', selectedElements)
      return
    }
    if (hasMatrix) {
      const diff = angle ? 1 : 0
      tlist.replaceItem(translateOrigin, 2 + diff)
      tlist.replaceItem(scale, 1 + diff)
      tlist.replaceItem(translateBack, Number(diff))
    } else {
      const N = tlist.numberOfItems
      tlist.replaceItem(translateBack, N - 3)
      tlist.replaceItem(scale, N - 2)
      tlist.replaceItem(translateOrigin, N - 1)
    }

    svgCanvas.selectorManager.requestSelector(selected).resize()
    showBaked(svgCanvas, state)
    // Live readout for the dimension panels — mirrors the anchor-based
    // scale transform being applied above so panels track the in-progress
    // resize instead of the pre-drag value (baked into attributes only at
    // mouseup via recalculateDimensions).
    svgCanvas.dragLiveResizeBox = { left, top, width, height, tx, ty, sx, sy }
    svgCanvas.call('transition', selectedElements)
  }

  return { down, move, current }
}
