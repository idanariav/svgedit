/**
 * Tool contract: `svgCanvas.registerTool({ id, pointerDown, pointerMove, pointerUp, … })`.
 *
 * A new drawing/editing tool plugs into the canvas through ONE interface
 * instead of adding cases to `event.js`'s mode `switch` or juggling the
 * `mouseDown` / `mouseMove` / `mouseUp` extension hooks (now the `gesture*` canvas events). What the registry gives a tool:
 *
 *  - **One coordinate convention.** Events carry `x, y` in document (content)
 *    units, unzoomed, grid-snapped and mapped into the current group's local
 *    space (`rawX, rawY` are the same without grid snap). The legacy extension
 *    hooks mixed spaces (`start_x` unzoomed, `mouse_x` *zoomed*), which every
 *    extension tool had to divide back out by hand.
 *  - **Automatic undo.** A gesture runs inside an undo transaction
 *    ({@link module:transaction}): `pointerDown` opens it, `pointerUp` commits
 *    it as ONE step (labelled `undoLabel`) or rolls everything back when it
 *    returns `'cancel'`. Every other way out rolls back too (Escape, a mode switch,
 *    undo, a new press, a lost focus, a context menu, a handler that throws): the
 *    gesture runs on the canvas's gesture session ({@link module:gesture-session}),
 *    which owns those exits. Tools never touch `addCommandToHistory`.
 *  - **Overlays** (`ctx.addOverlay`) live outside `#svgcontent`, so previews
 *    and guides are never recorded or saved.
 *
 * Dispatch happens in `event.js` *before* the mode `switch` and the extension
 * hooks: if a registered tool's id equals the current mode it handles the
 * event. A `pointerDown` that returns `false` declines and the legacy pipeline
 * runs as before. Touch is converted to synthetic mouse events by `core/touch.js`,
 * so this is the single entry point; don't assume pointer capture.
 *
 * The drag-drawn shapes are tools too (`shape-tools.ts`). The built-in select /
 * text / resize / rotate / zoom / node-edit modes stay in `event.ts`.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/tools/src/lib.rs` (`trait Tool`), MIT OR Apache-2.0.
 * @module tool-registry
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import type { Gesture, GestureEndReason } from './gesture-session.ts'
import { createDragIntent } from './pointer-intent.ts'
import { createPenInput } from './pen-input.ts'
import { createPlanePreview } from './perspective-preview.ts'
import type { PenState } from './pen-input.ts'
import type { DragIntent } from './pointer-intent.ts'
import type { SVGElementJSON } from '../svgcanvas.ts'
import { assignAttributes, cleanupElement, releasePreviewPointer } from './dom-utils.ts'
import { transformPoint, getMatrixToContent } from './math.ts'
import { NS } from './namespaces.ts'
import { EPHEMERAL_ATTR } from './history.js'
import { readDom } from './model-render.ts'
import { withChildren } from './model/edit.ts'
import type { ModelElement } from './model/node.ts'
import { isCreateInCurrentGroup, toCurrentGroupLocalPoint, fromCurrentGroupLocalPoint } from './event-group-context.ts'
import { isMac } from '../common/browser.ts'
import { error as logError, warn } from '../common/logger.ts'

const LOG = 'tool-registry'

export interface ToolMods {
  shift: boolean
  alt: boolean
  ctrl: boolean
  meta: boolean
  /** the platform command key (Cmd on macOS, Ctrl elsewhere) */
  mod: boolean
}

/**
 * One position of a stroke, in the same spaces as the event's `x, y` / `rawX, rawY`. A move event carries every position
 * the browser coalesced into it (see pen-input.ts), oldest first, the last being the event's own.
 */
export interface ToolSample {
  x: number
  y: number
  rawX: number
  rawY: number
  /** 0-1; only a pen reports one */
  pressure?: number
  /** degrees from upright; only a pen that senses tilt reports them */
  tiltX?: number
  tiltY?: number
}

export interface ToolEvent {
  /** document units, unzoomed, grid-snapped, group-local */
  x: number
  y: number
  /** same, before grid snapping */
  rawX: number
  rawY: number
  /** client coordinates */
  screenX: number
  screenY: number
  /** screen pixels moved since the press (0 on the press itself) */
  dragDistance: number
  /**
   * the press has become a drag (core/pointer-intent.ts: `DRAG_PX` from where it went down, measured straight) and stays one;
   * `false` on the press and on hover. Use it, not a threshold of the tool's own, so a click is a click in every tool.
   */
  dragging: boolean
  mods: ToolMods
  button: number
  /**
   * The device and, for a pen, its pressure / tilt at this event (`pen.pressure` is undefined for a mouse or a finger:
   * they report no real pressure). Undefined when no pointer event came before this one (a synthetic mouse event).
   */
  pen?: PenState
  /** the positions since the previous event (never empty: at least the event's own), for a curve finer than one point per frame */
  samples: ToolSample[]
  /** the original event, for edge cases */
  event: MouseEvent
}

export interface ToolContext {
  /** the SvgCanvas */
  canvas: SvgCanvas
  /** current zoom */
  zoom: number
  /** the press that began the current gesture */
  start?: ToolEvent
  /** the canvas's snapping, in document units */
  snap: (pt: { x: number, y: number }) => { x: number, y: number }
  /**
   * add a preview/guide element (never recorded). `space` is what its coordinates are in: `'document'` (the default) for
   * handles and guides in document units, `'drawing'` for a preview of what the tool will add, in the space its events
   * come in (`ev.x`, `ev.rawX`: the entered group's, which the overlay is not)
   */
  addOverlay: (el: Element, space?: 'document' | 'drawing') => void
  /** a point in the space the tool's events come in (`ev.x`), in document units: the overlay's and what a reading shows */
  toDocument: (pt: { x: number, y: number }) => { x: number, y: number }
  /**
   * Snap a point the tool worked out itself (a constrained end), in document units, to the objects and guides a pointer
   * snaps to, and show that snap's guides in place of the pointer's. As it was given while grid snapping is on.
   */
  snapToObjects: (pt: { x: number, y: number }) => { x: number, y: number }
  clearOverlays: () => void
  /**
   * Change the undo-menu text of the step the current gesture records. A press learns what it did only after it began (the
   * Pen's last click of a path may carry another one on, or join two): callable from `pointerUp` too.
   */
  relabel: (label: string) => void
  /** treat `el` as a newly created element */
  finishCreated: (el: Element, evt?: { altKey?: boolean }) => void
}

/**
 * One control of a tool's options bar (`ToolDef.options`). The editor draws the bar from these, so a tool
 * never builds UI of its own for them.
 */
export interface ToolOption {
  /** passed back to `setOption` */
  id: string
  /** already translated */
  label: string
  type: 'number' | 'select' | 'checkbox' | 'buttons' | 'button'
  /** the current value */
  value: number | string | boolean
  /** number */
  min?: number
  /** number */
  max?: number
  /** number */
  step?: number
  /** a `number` that is a length in the drawing: the field shows it in the display unit */
  length?: boolean
  /**
   * select, buttons; labels already translated. `buttons` is a row of presets: a click calls `setOption(id, value)`,
   * a double click `setOption(id, 'dblclick:' + value)`; `state` is drawn on the button (`active`, `modified`, `filled`, `empty`).
   * `button` is one action button: a click calls `setOption(id, true)`.
   */
  choices?: Array<{ value: string, label: string, title?: string, state?: 'active' | 'modified' | 'filled' | 'empty', preview?: ToolOptionPreview }>
  /** tooltip */
  title?: string
  /** the control is not relevant right now (e.g. the distance while spacing is by step count) */
  hidden?: boolean
  /**
   * How long the control stays on the bar when it is too narrow, 1-9 (default 5): the lowest rank moves into the bar's
   * "⋯" popover first (of two equal ranks, the later one). Give the control the user reaches for on every use the highest.
   */
  rank?: number
  /** a setting made once rather than on every use: it always lives in the bar's "⋯" popover */
  detail?: boolean
}

/**
 * `value` as the control `o` takes it (a number clamped to its range), or undefined when it does not: what a command, a
 * script or a test sends is checked against the same descriptor the bar is drawn from, before the tool sees it.
 */
export const toolOptionValue = (o: ToolOption, value: unknown): number | string | boolean | undefined => {
  const listed = (v: unknown): v is string => !o.choices || o.choices.some((c) => c.value === v)
  switch (o.type) {
    case 'number': {
      const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
      return Number.isFinite(n) ? Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, n)) : undefined
    }
    case 'checkbox':
    case 'button':
      if (value === true || value === 'true') return true
      return o.type === 'checkbox' && (value === false || value === 'false') ? false : undefined
    case 'select':
      return typeof value === 'string' && listed(value) ? value : undefined
    case 'buttons':
      // a double click on a preset sends 'dblclick:<value>'
      return typeof value === 'string' && listed(value.replace(/^dblclick:/, '')) ? value : undefined
  }
}

/** A small picture drawn on a preset button (a brush's stroke): one filled path in the text colour. */
export interface ToolOptionPreview {
  d: string
  viewBox: string
  /** 0-1 */
  opacity?: number
}

export interface ToolDef {
  /** the mode name passed to `setMode()` */
  id: string
  /** the mode became current */
  activate?: (ctx: ToolContext) => void
  /** the mode is being left */
  deactivate?: (ctx: ToolContext) => void
  /**
   * the drawing under the tool is being replaced: forget what it holds of it, writing nothing (default: `deactivate`, which
   * a tool that finishes a draft when it is left must not get). `activate` follows once the new drawing is in.
   */
  discard?: (ctx: ToolContext) => void
  /** return `false` to decline (legacy pipeline handles it); a tool without one never takes a press (Select: options, hover and keys only) */
  pointerDown?: (ctx: ToolContext, ev: ToolEvent) => void | false
  /** during a press; also on hover when `wantsHover` */
  pointerMove?: (ctx: ToolContext, ev: ToolEvent) => void
  /**
   * return `'cancel'` to roll the gesture back instead of committing, or
   * `{ created }` for a new element to finish (opacity, events, select it, …), or `{ create }` for one the registry makes through the
   * model (the JSON `addSVGElementsFromJson` takes; nothing is drawn until then, so the tool's preview is an overlay).
   * With `created` / `create`, `select: false` leaves the new element unselected and the tool armed (a sketching tool that
   * draws many strokes in a row), and `stayInTool` keeps the tool armed whatever the keys held at release (default: Alt does).
   * `asSaved` marks a `created` element that already has its look (a saved library shape): no current opacity, no type
   * default class.
   * `{ pick }` is a click that drew nothing but landed on an object: the gesture is rolled back, then `pick` is selected
   * in Select. Selecting from inside `pointerUp` does not last: a roll back restores the selection of the press.
   */
  pointerUp?: (ctx: ToolContext, ev: ToolEvent) => void | 'cancel' | { created?: Element, create?: SVGElementJSON, asSaved?: boolean, select?: boolean, stayInTool?: boolean, pick?: Element }
  /**
   * return true when handled.
   * Escape never reaches this: the registry cancels the gesture and lets the editor leave the tool.
   */
  keyDown?: (ctx: ToolContext, ev: KeyboardEvent) => boolean
  /**
   * a key the tool took in `keyDown` went up. Called for every key release while the tool is the mode, so a tool that tracks
   * a held key (Space moves the anchor the Pen is placing) never misses its release.
   */
  keyUp?: (ctx: ToolContext, ev: KeyboardEvent) => void
  /**
   * the tool holds a drawing it has not written yet (a path being clicked out point by point). While it does, undo and redo
   * are the draft's (`stepDraft`): an undo of the drawing would take back an earlier step, and finishing the draft would then
   * throw that step's redo away.
   */
  holdsDraft?: () => boolean
  /** undo (`redo` false) or redo one point of the draft; required with `holdsDraft` */
  stepDraft?: (ctx: ToolContext, redo: boolean) => void
  /** The window lost focus: forget any key held down, whose release may never arrive. */
  blur?: (ctx: ToolContext) => void
  /** the gesture was rolled back (Escape, mode switch, `'cancel'`, an error): reset the tool's own state */
  cancel?: (ctx: ToolContext) => void
  /**
   * the controls of the tool's options bar, shown while the tool is the mode;
   * read again after every `setOption` and mode change, so `value` / `hidden` may depend on the tool's state
   */
  options?: () => ToolOption[]
  /** the user changed a control of `options()` */
  setOption?: (id: string, value: number | string | boolean) => void
  /**
   * The box shape being drawn (rect, ellipse, polygon …), in the drawing or in the tool overlay. A tool that has one
   * draws on the active perspective plane: the shape previews there and is put there by the step that creates it.
   */
  planeShape?: () => Element | null
  /** undo-menu text of the gesture (default: the id) */
  undoLabel?: string
  /**
   * the CSS cursor of the canvas while the tool is the mode
   * (set on activate, removed on deactivate). A cursor that follows what is under the pointer goes through
   * `svgCanvas.setCursorHint(name)`: the editor picks the artwork (core never does)
   */
  cursor?: string | ((ctx: ToolContext) => string)
  /** a finished gesture leaves its overlay on show (a readout); the tool clears it itself on the next press and in `deactivate` */
  keepOverlays?: boolean
  /**
   * The tool keeps its own undo transaction across gestures (a session: puppet warp pins, then drags, then one commit). The
   * registry opens no transaction per press, so a cancelled gesture (mode switch mid-drag, a stray press) calls `cancel` and
   * nothing else, instead of dooming the session's transaction. `undoLabel` is unused.
   */
  ownsUndo?: boolean
  /** receive `pointerMove` with no button down */
  wantsHover?: boolean
  /** created elements keep the `opacity` the tool stamped (the brush has its own) */
  keepOpacity?: boolean
  /**
   * `ev.x` / `ev.y` also snap to other objects' anchors, bounding boxes and the page (with guides),
   * when grid snapping is off. Opt in only if the tool places points with `x` / `y` (not `rawX` / `rawY`) on press AND drag.
   */
  snap?: boolean
  /**
   * With `snap`: where the line being drawn leaves from (the last anchor, the start of a segment), in the same space as `x` / `y`,
   * or null when the tool has no such point yet. Construction angles, perpendicular and tangent snapping measure from it.
   */
  snapFrom?: () => { x: number, y: number } | null
}

/** The members `tool-registry.ts` gives its canvas. */
export interface ToolRegistryApi {
  /**
   * Register a tool whose id is the mode name `setMode(id)` switches to (core/tool-registry.js).
   * Events arrive in document units; each press-to-release gesture is one undo step.
   */
  registerTool(def: ToolDef): void
  /** The options bar of the current tool (or tool `id`): empty when it has none. */
  getToolOptions(id?: string): ToolOption[]
  setToolOption(optionId: string, value: number | string | boolean, id?: string): boolean
  unregisterTool(id: string): boolean
  hasTool(id: string): boolean
  /** Finish a newly created element like a drawn shape (opacity, events, select it unless locked). */
  finishCreatedElement(el: Element, evt?: { altKey?: boolean }, opts?: FinishOptions): void
  toolPointerDown(evt: MouseEvent): boolean
  toolPointerMove(evt: MouseEvent): boolean
  toolPointerUp(evt: MouseEvent): boolean
  toolHover(evt: MouseEvent): void
  activeToolSnaps(): boolean
  /** Offer a key to the active registered tool; true when it was handled (the caller should preventDefault). */
  toolKeyDown(evt: KeyboardEvent): boolean
  /** The active tool holds an unfinished drawing, which undo and redo step through (`ToolDef.holdsDraft`). */
  toolHoldsDraft(): boolean
  /** Give an undo or redo to the active tool's draft; false when it holds none and the drawing's history should move. */
  stepToolDraft(redo: boolean): boolean
  /** Tell the active registered tool a key went up. */
  toolKeyUp(evt: KeyboardEvent): void
  toolModeChanged(prev: string, next: string): void
  /** The drawing is about to be replaced: the active tool lets go of it (`discard`, else `deactivate`). */
  toolDocumentLeaving(): void
  /** The new drawing is in: the active tool starts over on it (`activate`). */
  toolDocumentReplaced(): void
  /** `#svgcontent`'s box or viewBox changed: put the tool overlay back on it. */
  refreshToolOverlay(): void
}

/** What `finishCreated` is told about the element a tool made. */
export interface FinishOptions {
  /** leave the element's own `opacity` alone */
  keepOpacity?: boolean
  /** `false`: do not select the element (the tool stays armed too) */
  select?: boolean
  /** keep the tool armed (default: only when Alt is held at release) */
  stayInTool?: boolean
}

/** A registered tool's gesture on the session: the tool and the press that began it. */
interface ToolGestureState { tool: ToolDef, start: ToolEvent, intent: DragIntent }

const TOOL_KIND = 'tool:'

export const createToolRegistry = (canvas: SvgCanvas): ToolRegistryApi => {
  const svgCanvas = canvas

  const tools = new Map<string, ToolDef>()
  /** Pen pressure, tilt and coalesced positions, read once per mouse event (pen-input.ts). */
  const penInput = createPenInput(svgCanvas.svgroot, svgCanvas.destroyAbort?.signal)

  /** The active gesture when it is a registered tool's. */
  const current = (): Gesture<ToolGestureState> | null => {
    const g = svgCanvas.activeGesture()
    return g?.kind.startsWith(TOOL_KIND) ? g as Gesture<ToolGestureState> : null
  }
  let overlay: SVGSVGElement | null = null
  /** The press of the gesture whose `pointerUp` is running (the gesture itself is already closed). */
  let endingStart: ToolEvent | null = null
  /** The gesture whose `pointerUp` is running (detached, its transaction still open): `ctx.relabel` reaches it. */
  let endingGesture: Gesture<ToolGestureState> | null = null

  // ---- coordinates --------------------------------------------------------

  /**
   * Map a mouse event to the tool coordinate convention. Uses the root CTM the
   * last mouseDown stored (like every other handler), refreshed on demand for
   * hover.
   * @param tool the tool the event is for; one with `snap` gets object snapping
   */
  const toToolEvent = (evt: MouseEvent, downClient?: { x: number, y: number }, tool?: ToolDef, intent?: DragIntent): ToolEvent => {
    const rootSctm = svgCanvas.requireRootSctm()
    /** a client position in the tool's spaces; only the event's own is object-snapped */
    const map = (clientX: number, clientY: number, snapObjects: boolean) => {
      let { x, y } = transformPoint(clientX, clientY, rootSctm)
      if (isCreateInCurrentGroup(svgCanvas)) ({ x, y } = toCurrentGroupLocalPoint(svgCanvas, x, y))
      const raw = { x, y }
      if (svgCanvas.getCurConfig().gridSnapping) ({ x, y } = snapToGridPoint(x, y))
      else if (snapObjects && tool?.snap) ({ x, y } = svgCanvas.drawSnap.snapDrawPoint(x, y, { tool: true, from: tool.snapFrom?.() }))
      return { x, y, rawX: raw.x, rawY: raw.y }
    }
    const here = map(evt.clientX, evt.clientY, true)
    const { samples: raw, pen } = penInput.take()
    // the mouse event's own position is the newest sample; a pointer sample with the same position carries the pen data
    const samples: ToolSample[] = raw.map((s) => ({ ...map(s.clientX, s.clientY, false), pressure: s.pressure, tiltX: s.tiltX, tiltY: s.tiltY }))
    const newest = raw[raw.length - 1]
    if (!newest || newest.clientX !== evt.clientX || newest.clientY !== evt.clientY) {
      samples.push({ ...here, pressure: pen?.pressure, tiltX: pen?.tiltX, tiltY: pen?.tiltY })
    } else {
      Object.assign(samples[samples.length - 1], { x: here.x, y: here.y })
    }
    const mac = isMac()
    return {
      ...here,
      screenX: evt.clientX,
      screenY: evt.clientY,
      dragDistance: downClient ? Math.hypot(evt.clientX - downClient.x, evt.clientY - downClient.y) : 0,
      dragging: intent ? intent.update(evt.clientX, evt.clientY) : false,
      mods: {
        shift: Boolean(evt.shiftKey),
        alt: Boolean(evt.altKey),
        ctrl: Boolean(evt.ctrlKey),
        meta: Boolean(evt.metaKey),
        mod: Boolean(mac ? evt.metaKey : evt.ctrlKey)
      },
      button: evt.button ?? 0,
      pen: pen ?? undefined,
      samples,
      event: evt
    }
  }

  const refreshRootSctm = (): boolean => {
    const screenToDoc = svgCanvas.frames.screenToDoc()
    if (screenToDoc) svgCanvas.setRootSctm(screenToDoc)
    return Boolean(screenToDoc)
  }

  /** A point being drawn, on the grid: the active perspective plane's gridlines, else the square lattice. */
  const snapToGridPoint = (x: number, y: number): { x: number, y: number } =>
    svgCanvas.perspective?.snapPoint(x, y) ?? svgCanvas.snapPointToGrid(x, y)

  const planePreview = createPlanePreview(svgCanvas, (el) => ctx.addOverlay(el, 'drawing'))

  // ---- overlays -------------------------------------------------------------

  const placeOverlay = (el: SVGSVGElement): void => {
    const content = svgCanvas.getSvgContent()
    for (const attr of ['x', 'y', 'width', 'height', 'viewBox']) {
      const v = content.getAttribute(attr)
      if (v !== null) el.setAttribute(attr, v)
    }
  }

  /** An `<svg>` in `#svgroot` sharing `#svgcontent`'s box and viewBox, so overlay children use document units. */
  const ensureOverlay = (): SVGSVGElement => {
    if (!overlay) {
      overlay = svgCanvas.getSvgRoot().ownerDocument.createElementNS(NS.SVG, 'svg') as SVGSVGElement
      assignAttributes(overlay, { id: 'toolOverlay', overflow: 'visible', style: 'pointer-events: none;', 'data-se-ephemeral': '' })
    }
    placeOverlay(overlay)
    if (overlay.parentNode !== svgCanvas.getSvgRoot()) svgCanvas.getSvgRoot().append(overlay)
    return overlay
  }

  const clearOverlays = (): void => {
    if (overlay) overlay.replaceChildren()
  }

  /** `#svgcontent`'s box changed (zoom, canvas size): an overlay left on show (`keepOverlays`, a draft) moves with it. */
  const refreshToolOverlay = (): void => {
    if (overlay) placeOverlay(overlay)
  }

  // ---- context ----------------------------------------------------------------

  /**
   * Make a new element the shape it will stay (its opacity, attributes left at their defaults dropped, its type's default
   * class through `elementInserted`) before the gesture's step closes: what is written after it is outside the history.
   */
  const settle = (el: Element, keepOpacity?: boolean, asSaved?: boolean): void => {
    if (!keepOpacity && !asSaved) el.setAttribute('opacity', String(svgCanvas.getStyle().opacity))
    releasePreviewPointer(el)
    cleanupElement(el)
    // A precise "this element was just created" signal, distinct from 'changed' (which also fires for moves and edits)
    if (!asSaved) svgCanvas.call('elementInserted', [el])
  }

  /** Hand a finished element to the user: select it (which returns to Select, as every drawing tool does) and announce it. */
  const adopt = (el: Element, evt?: { altKey?: boolean }, opts?: FinishOptions): void => {
    svgCanvas.gesture.addedNew = true
    svgCanvas.gesture.pendingNewElement = el
    if (svgCanvas.getCurConfig().selectNew) {
      const stay = opts?.stayInTool ?? Boolean(evt?.altKey)
      // A tool that creates an element hands control back to Select, like every drawing tool.
      if (!stay && opts?.select !== false && !svgCanvas.getToolLocked()) svgCanvas.setMode('select')
      // Lock mode: leave the new shape unselected so its box/grips don't cover where the next one goes.
      if (opts?.select !== false && !svgCanvas.getToolLocked()) svgCanvas.selectOnly([el], true)
    }
    svgCanvas.call('changed', [el])
  }

  /**
   * A shape drawn as a preview in the drawing (`data-se-ephemeral`) becomes part of it: the model gets the element, the
   * renderer puts it in the DOM. Returns the live element.
   */
  const commitPreview = (preview: Element): Element | null => {
    const parent = preview.parentNode as Element | null
    const at = parent && svgCanvas.snapshotHistory.pathOf(parent)
    if (!parent || !at) return null
    const loose = preview.cloneNode(true) as Element
    loose.removeAttribute(EPHEMERAL_ATTR)
    releasePreviewPointer(loose)
    const model = readDom(loose) as ModelElement
    const { id } = preview
    preview.remove()
    svgCanvas.snapshotHistory.edit(`Create ${loose.tagName}`, (root) => withChildren(root, at, (kids) => [...kids, model]))
    return svgCanvas.getElement(id) ?? null
  }

  /** The new shape fades in from its preview's opacity: an animation of what is shown, never of the drawing's attributes. */
  const fadeIn = (el: Element, shown: string | null): void => {
    const from = Number.parseFloat(shown ?? '')
    const to = Number.parseFloat(el.getAttribute('opacity') ?? '1')
    if (Number.isFinite(from) && from !== to) (el as SVGElement).animate?.([{ opacity: from }, { opacity: to }], { duration: 200 })
  }

  const finishCreated = (el: Element, evt?: { altKey?: boolean }, opts?: FinishOptions): void => {
    settle(el, opts?.keepOpacity)
    adopt(el, evt, opts)
  }

  // ---- context ----------------------------------------------------------------

  const ctx: ToolContext = {
    canvas: svgCanvas,
    get zoom () { return svgCanvas.getZoom() },
    get start () { return current()?.state.start ?? endingStart ?? undefined },
    snap: (pt) => (svgCanvas.getCurConfig().gridSnapping ? snapToGridPoint(pt.x, pt.y) : pt),
    addOverlay: (el, space = 'document') => {
      const group = space === 'drawing' && isCreateInCurrentGroup(svgCanvas) ? svgCanvas.getCurrentGroup() : null
      if (!group) {
        ensureOverlay().append(el)
        return
      }
      // the entered group's space, as the events were mapped into it (event-group-context.ts)
      const m = getMatrixToContent(group)
      const wrap = document.createElementNS(NS.SVG, 'g')
      assignAttributes(wrap, { transform: `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})` })
      wrap.append(el)
      ensureOverlay().append(wrap)
    },
    toDocument: (pt) => (isCreateInCurrentGroup(svgCanvas) ? fromCurrentGroupLocalPoint(svgCanvas, pt.x, pt.y) : { x: pt.x, y: pt.y }),
    snapToObjects: (pt) => {
      if (svgCanvas.getCurConfig().gridSnapping) return pt
      const local = isCreateInCurrentGroup(svgCanvas)
      const at = local ? toCurrentGroupLocalPoint(svgCanvas, pt.x, pt.y) : pt
      const to = svgCanvas.drawSnap.snapDrawPoint(at.x, at.y, { tool: true })
      return local ? fromCurrentGroupLocalPoint(svgCanvas, to.x, to.y) : to
    },
    clearOverlays,
    relabel: (label) => { (current() ?? endingGesture)?.relabel(label) },
    finishCreated
  }

  // ---- gesture lifecycle ----------------------------------------------------

  /** What a rolled-back tool gesture puts back besides the drawing: its overlays, the started flag, the tool's own state. */
  const toolCancelled = (tool: ToolDef) => (why: GestureEndReason): void => {
    if (why === 'declined') return // the tool turned the press down: it has nothing to reset
    planePreview.end()
    clearOverlays()
    svgCanvas.setStarted(false)
    try { tool.cancel?.(ctx) } catch (err) { logError(`Tool "${tool.id}" cancel() failed`, err, LOG) }
  }

  /** @returns whether a registered tool handled the press */
  const toolPointerDown = (evt: MouseEvent): boolean => {
    const tool = tools.get(svgCanvas.getCurrentMode())
    if (!tool?.pointerDown) return false // no gesture is begun for a press the tool has no use for
    const start = toToolEvent(evt, undefined, tool)
    // a gesture still open (its release never came) is cancelled by the session as a 'new press'
    const gesture = svgCanvas.beginGesture<ToolGestureState>(TOOL_KIND + tool.id, {
      state: { tool, start, intent: createDragIntent(start.screenX, start.screenY) },
      label: tool.undoLabel ?? tool.id,
      ownsUndo: tool.ownsUndo,
      onCancel: toolCancelled(tool),
      log: { at: [start.x, start.y] }
    })
    let declined: boolean
    try {
      declined = tool.pointerDown(ctx, start) === false
    } catch (err) {
      gesture.cancel('error')
      throw err
    }
    if (declined) {
      gesture.cancel('declined')
      return false
    }
    svgCanvas.setStarted(true)
    return true
  }

  /** @returns whether a registered tool handled the move */
  const toolPointerMove = (evt: MouseEvent): boolean => {
    const gesture = current()
    if (!gesture) return false
    const { tool, start, intent } = gesture.state
    try {
      planePreview.end()
      tool.pointerMove?.(ctx, toToolEvent(evt, { x: start.screenX, y: start.screenY }, tool, intent))
      planePreview.show(tool.planeShape?.())
    } catch (err) {
      gesture.cancel('error')
      throw err
    }
    return true
  }

  /** Hover (no press): only tools that asked for it. */
  const toolHover = (evt: MouseEvent): void => {
    const tool = tools.get(svgCanvas.getCurrentMode())
    if (!tool?.wantsHover || current() || !refreshRootSctm()) return
    try {
      const ev = toToolEvent(evt)
      // A tool that opted in with `snap` sees the point a press would land on, as the guides show.
      if (tool.snap && !svgCanvas.getCurConfig().gridSnapping) {
        ({ x: ev.x, y: ev.y } = svgCanvas.drawSnap.hoverDrawSnap(ev.x, ev.y, { tool: true, from: tool.snapFrom?.() }))
      }
      tool.pointerMove?.(ctx, ev)
    } catch (err) {
      logError(`Tool "${tool.id}" hover failed`, err, LOG)
    }
  }

  /** @returns whether a registered tool handled the release */
  const toolPointerUp = (evt: MouseEvent): boolean => {
    const gesture = current()
    if (!gesture) return false
    const { tool, start, intent } = gesture.state
    gesture.detach() // before anything below can call setMode(), which would cancel it
    svgCanvas.setStarted(false)
    let result: ReturnType<NonNullable<ToolDef['pointerUp']>>
    planePreview.end()
    endingStart = start
    endingGesture = gesture
    try {
      result = tool.pointerUp?.(ctx, toToolEvent(evt, { x: start.screenX, y: start.screenY }, tool, intent))
    } catch (err) {
      gesture.cancel('error')
      throw err
    } finally {
      endingStart = null
      endingGesture = null
    }
    if (result === 'cancel') {
      gesture.cancel('the tool declined on release')
      return true
    }
    const finish = result && typeof result === 'object' ? result : {}
    if (finish.pick) {
      gesture.cancel('a click that picked an object')
      svgCanvas.setMode('select')
      svgCanvas.selectOnly([finish.pick], true)
      return true
    }
    if (!tool.keepOverlays) clearOverlays()
    let created = finish.created
    if (finish.create) {
      created = svgCanvas.insertElementFromJson(finish.create) ?? undefined
      if (!created) {
        gesture.cancel('the element could not be created')
        return true
      }
    }
    let shown: string | null = null
    if (created) {
      shown = created.hasAttribute(EPHEMERAL_ATTR) ? created.getAttribute('opacity') : null
      settle(created, tool.keepOpacity, finish.asSaved)
      if (created.hasAttribute(EPHEMERAL_ATTR)) {
        const committed = commitPreview(created)
        if (!committed) {
          created.remove()
          gesture.cancel('the element could not be created')
          return true
        }
        created = committed
        fadeIn(created, shown)
      }
    }
    if (created && tool.planeShape) {
      const placed = svgCanvas.perspective.placeDrawn(created)
      if (!placed) {
        gesture.cancel('the shape reaches beyond the horizon of the perspective plane')
        svgCanvas.call('perspectiveRefused', undefined)
        return true
      }
      created = placed
    }
    gesture.commit({ created: created?.id })
    if (created) adopt(created, evt, { select: finish.select, stayInTool: finish.stayInTool })
    return true
  }

  /** Key events a tool has handled. */
  const handledKeys = new WeakSet<KeyboardEvent>()

  /** @returns whether the key was handled (the caller should preventDefault) */
  const toolKeyDown = (evt: KeyboardEvent): boolean => {
    if (evt.key === 'Escape') {
      svgCanvas.cancelGesture('escape')
      return false
    }
    // The editor has two keydown listeners (the shortcut dispatcher and the canvas one) and either may run
    // first: a key a tool took is taken once, and the other listener hears that it was.
    if (handledKeys.has(evt)) return true
    const tool = tools.get(svgCanvas.getCurrentMode())
    if (!tool?.keyDown) return false
    try {
      const handled = tool.keyDown(ctx, evt) === true
      if (handled) handledKeys.add(evt)
      return handled
    } catch (err) {
      logError(`Tool "${tool.id}" keyDown failed`, err, LOG)
      return false
    }
  }

  const toolHoldsDraft = (): boolean => Boolean(tools.get(svgCanvas.getCurrentMode())?.holdsDraft?.())

  const stepToolDraft = (redo: boolean): boolean => {
    const tool = tools.get(svgCanvas.getCurrentMode())
    if (!tool?.holdsDraft?.()) return false
    tool.stepDraft?.(ctx, redo)
    return true
  }

  /** @returns nothing: a release is never "handled", the tool only hears of it */
  const toolKeyUp = (evt: KeyboardEvent): void => {
    const tool = tools.get(svgCanvas.getCurrentMode())
    if (!tool?.keyUp) return
    try {
      tool.keyUp(ctx, evt)
    } catch (err) {
      logError(`Tool "${tool.id}" keyUp failed`, err, LOG)
    }
  }

  // The editor's own keyup handler only knows its pan mode, so the registry listens for releases itself (a held Space the
  // tool took in keyDown, or Alt / Shift a tool reads as a mode, must not stay "down" if the key goes up unseen).
  const abort = svgCanvas.destroyAbort?.signal
  window.addEventListener('keyup', toolKeyUp, abort ? { signal: abort } : undefined)
  // A key let go in another window is never heard of: losing this one ends every hold.
  window.addEventListener('blur', () => { tools.get(svgCanvas.getCurrentMode())?.blur?.(ctx) }, abort ? { signal: abort } : undefined)

  /** Called by `setMode()`. */
  const toolModeChanged = (prev: string, next: string): void => {
    if (prev === next) return
    svgCanvas.cancelGesture('mode switch')
    const out = tools.get(prev)
    const into = tools.get(next)
    try { out?.deactivate?.(ctx) } catch (err) { logError(`Tool "${prev}" deactivate() failed`, err, LOG) }
    if (out?.cursor) svgCanvas.getSvgRoot().style.removeProperty('cursor')
    if (into?.cursor) svgCanvas.getSvgRoot().style.cursor = typeof into.cursor === 'function' ? into.cursor(ctx) : into.cursor
    try { into?.activate?.(ctx) } catch (err) { logError(`Tool "${next}" activate() failed`, err, LOG) }
  }

  const toolDocumentLeaving = (): void => {
    const tool = tools.get(svgCanvas.getCurrentMode())
    try { (tool?.discard ?? tool?.deactivate)?.(ctx) } catch (err) { logError(`Tool "${tool?.id}" failed to let go of the drawing`, err, LOG) }
  }
  const toolDocumentReplaced = (): void => {
    const tool = tools.get(svgCanvas.getCurrentMode())
    try { tool?.activate?.(ctx) } catch (err) { logError(`Tool "${tool?.id}" activate() failed`, err, LOG) }
  }

  // ---- public API ---------------------------------------------------------------

  /** Register a tool. Its id is the mode name `setMode(id)` switches to. */
  const registerTool = (def: ToolDef): void => {
    if (!def || typeof def.id !== 'string' || !def.id || (def.pointerDown !== undefined && typeof def.pointerDown !== 'function')) {
      throw new TypeError('A tool needs an id, and a pointerDown that is a function when it has one')
    }
    if (tools.has(def.id)) {
      warn(`Tool "${def.id}" is already registered; replacing it`, undefined, LOG)
      if (current()?.state.tool.id === def.id) svgCanvas.cancelGesture('replaced')
    }
    tools.set(def.id, def)
  }

  /** @returns whether a tool was removed */
  const unregisterTool = (id: string): boolean => {
    if (current()?.state.tool.id === id) svgCanvas.cancelGesture('replaced')
    return tools.delete(id)
  }

  /** The options bar of the current tool (or of tool `id`): empty when it has none. */
  const getToolOptions = (id: string = svgCanvas.getMode()): ToolOption[] => {
    try {
      return tools.get(id)?.options?.() ?? []
    } catch (err) {
      logError(`Tool "${id}" options() failed`, err, LOG)
      return []
    }
  }

  /**
   * Change one control of the current tool's (or tool `id`'s) options bar.
   * @returns whether the tool took it: false for a control it does not have or a value the control does not take
   */
  const setToolOption = (optionId: string, value: number | string | boolean, id: string = svgCanvas.getMode()): boolean => {
    const tool = tools.get(id)
    if (!tool?.setOption) return false
    try {
      const option = tool.options?.().find((o) => o.id === optionId)
      const checked = option && toolOptionValue(option, value)
      if (checked === undefined) {
        warn(`Tool "${id}" option "${optionId}" does not take ${JSON.stringify(value)}`, undefined, LOG)
        return false
      }
      tool.setOption(optionId, checked)
      return true
    } catch (err) {
      logError(`Tool "${id}" setOption() failed`, err, LOG)
      return false
    }
  }

  return {
    registerTool,
    getToolOptions,
    setToolOption,
    unregisterTool,
    hasTool: (id: string) => tools.has(id),
    finishCreatedElement: finishCreated,
    // Called from event.js / setMode / the editor's key handler.
    toolPointerDown,
    toolPointerMove,
    toolPointerUp,
    toolHover,
    activeToolSnaps: () => Boolean(tools.get(svgCanvas.getCurrentMode())?.snap),
    toolKeyDown,
    toolHoldsDraft,
    stepToolDraft,
    toolKeyUp,
    toolModeChanged,
    toolDocumentLeaving,
    toolDocumentReplaced,
    refreshToolOverlay
  }
}
