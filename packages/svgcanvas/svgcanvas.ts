/**
 * Numerous tools for working with the editor's "canvas".
 * @module svgcanvas
 *
 * @license MIT
 *
 * @copyright 2010 Alexis Deveria, 2010 Pavol Rusnak, 2010 Jeff Schiller, 2021 OptimistikSAS
 *
 */
import { cssFontFamily } from './core/font-use.ts'
import { drawnOpacity, opacityEdits } from './core/group-opacity.ts'
import { createInteractionStyle, type InteractionStyle } from './core/interaction-style.ts'
import { createFrames, type Frames } from './core/frames.ts'
import './core/path-seg-shim.js' // SVGPathSeg/SVGPathSegList replacement (see core/path-seg-shim.js)

import Paint from './core/paint.ts'
import * as pathModule from './core/path.ts'
import * as draw from './core/draw.ts'
import { createPasteElem } from './core/paste-elem.ts'
import type { PasteElemApi } from './core/paste-elem.ts'
import { init as touchInit } from './core/touch.ts'
import { svgRootElement } from './core/svgroot.ts'
import { createUndo } from './core/undo.ts'
import type { UndoApi } from './core/undo.ts'
import { createTransaction } from './core/transaction.ts'
import type { TransactionApi } from './core/transaction.ts'
import { checkDrawing } from './core/drawing-invariants.ts'
import { describeElement } from './core/debug-events.ts'
import { createGestureSession } from './core/gesture-session.ts'
import type { GestureSessionApi } from './core/gesture-session.ts'
import { createToolRegistry } from './core/tool-registry.ts'
import { paramsOf, DEFAULT_BRUSH } from './core/brush-model.ts'
import { registerPenTool } from './core/pen-tool.ts'
import { registerShapeTools } from './core/shape-tools.ts'
import { registerMarqueeTool } from './core/marquee-tool.ts'
import { createKeyObject } from './core/key-object.ts'
import { createSelectOps } from './core/select-ops.ts'
import { createGroupBy } from './core/group-by.ts'
import type { ToolRegistryApi } from './core/tool-registry.ts'
import { createSelection } from './core/selection.ts'
import type { SelectionApi } from './core/selection.ts'
import { createTextActions } from './core/text-actions.ts'
import { createEvent } from './core/event.ts'
import type { EventApi } from './core/event.ts'
import { createJson } from './core/json.ts'
import type { JsonApi } from './core/json.ts'
import * as elemGetSet from './core/elem-get-set.ts'
import { createSelectedElem } from './core/selected-elem.ts'
import { createModelCommands } from './core/model-commands.ts'
import type { ModelCommandsApi } from './core/model-commands.ts'
import type { SelectedElemApi } from './core/selected-elem.ts'
import { createBlurEvent } from './core/blur-event.ts'
import type { BlurEventApi } from './core/blur-event.ts'
import { getReverseNS, NS } from './core/namespaces.ts'
import {
  assignAttributes,
  cleanupElement,
  getUrlFromAttr,
  getHref,
  setHref,
  remapElementIdsAndRefs,
  createDomUtils,
  $id,
  $req,
  $qa,
  $qq,
  scopedId,
  scopedReq,
  scopedQa,
  scopedQq,
  $click,
  getFeGaussianBlur,
  stringToHTML,
  insertChildAtIndex
} from './core/dom-utils.ts'
import type { DomUtilsApi } from './core/dom-utils.ts'
import {
  getBBoxOfElementAsPath,
  createBBoxUtils
} from './core/bbox-utils.ts'
import type { BBoxUtilsApi } from './core/bbox-utils.ts'
import { convertToPath } from './core/path-utils.ts'
import { encode64, decode64, blankPageObjectURL } from './core/encoding-utils.ts'
import {
  matrixMultiply,
  hasMatrixTransform,
  transformListToTransform
} from './core/math.ts'
import { isExtensionHook, EXTENSION_LIFECYCLE_METHODS } from './core/extension-hooks.ts'
import { warn } from './common/logger.ts'
import { createUnits, getTypeMap } from './core/units.ts'
import { createSvgExec } from './core/svg-exec.ts'
import type { SvgExecApi } from './core/svg-exec.ts'
import { createSvgDefs } from './core/svg-defs.ts'
import type { SvgDefsApi } from './core/svg-defs.ts'
import { createCoords } from './core/coords.ts'
import type { CoordsApi } from './core/coords.ts'
import { createRecalculate } from './core/recalculate.ts'
import type { RecalculateApi } from './core/recalculate.ts'
import { createSelect } from './core/select.ts'
import type { SelectApi } from './core/select.ts'
import { clearSvgContentElement } from './core/clear.ts'
import { createCurrentPaint } from './core/current-paint.ts'
import type { CurrentPaint } from './core/current-paint.ts'
import { createBooleanOps } from './core/boolean-ops.ts'
import { createPathOffset } from './core/path-offset.ts'
import type { PathOffsetApi } from './core/path-offset.ts'
import { createPathSimplify } from './core/path-simplify.ts'
import type { PathSimplifyApi } from './core/path-simplify.ts'
import { createCornerRadius } from './core/corner-radius.ts'
import type { CornerRadiusApi } from './core/corner-radius.ts'
import { createTaperStroke } from './core/taper-stroke.ts'
import type { TaperStrokeApi } from './core/taper-stroke.ts'
import { createObjectState, isObjectHidden, isPanelObject } from './core/object-state.ts'
import type { ObjectStateApi } from './core/object-state.ts'
import { createDrawSnap } from './core/draw-snap.ts'
import { createSnap } from './core/snap.ts'
import { createGestureState, gestureLeftovers } from './core/gesture-state.ts'
import { createGuides } from './core/guides.ts'
import type { GuidesApi } from './core/guides.ts'
import { createDashFit } from './core/dash-fit.ts'
import type { DashFitApi } from './core/dash-fit.ts'
import { createArrowAlign } from './core/arrow-align.ts'
import type { ArrowAlignApi } from './core/arrow-align.ts'
import { createPathJoin } from './core/path-join.ts'
import { createPathCut } from './core/path-cut.ts'
import type { PathJoinApi } from './core/path-join.ts'
import type { PathCutApi } from './core/path-cut.ts'
import { createLiveStack } from './core/live-stack.ts'
import type { LiveStackApi } from './core/live-stack.ts'
import { createArtBrush } from './core/art-brush-canvas.ts'
import type { ArtBrushApi } from './core/art-brush-canvas.ts'
import { createBlend } from './core/blend-canvas.ts'
import type { BlendApi } from './core/blend-canvas.ts'
import { createLiveEffects } from './core/live-effects.ts'
import type { LiveEffectsApi } from './core/live-effects.ts'
import { init as liveEffectsDistortInit } from './core/live-effects-distort.ts'
import { init as warpInit } from './core/warp.ts'
import { init as distortInit } from './core/distort.ts'
import { init as rotate3dInit } from './core/rotate3d.ts'
import { createTextPath } from './core/text-path.ts'
import { bindTextPathHandle } from './core/text-path-handle.ts'
import { createTextStyle } from './core/text-style.ts'
import type { TextStyleApi } from './core/text-style.ts'
import type { TextPathApi } from './core/text-path.ts'
import { createShapeBuilder } from './core/shape-builder.ts'
import { createClipMask } from './core/clip-mask.ts'
import { createTransparency } from './core/transparency.ts'
import { createGrayscaleDrawing } from './core/grayscale-drawing.ts'
import { createDrawInside } from './core/draw-inside.ts'
import { createPaintLayers } from './core/paint-layers.ts'
import { createPaintPreview, paintTargets } from './core/paint-preview.ts'
import type { PaintProperty } from './core/paint-preview.ts'
import { createSwatches } from './core/swatches.ts'
import { createObjectHighlight } from './core/object-highlight.ts'
import { createCutter } from './core/cutter.ts'
import type { CutterApi } from './core/cutter.ts'
import { createSegment } from './core/segment.ts'
import type { SegmentApi } from './core/segment.ts'
import { createImageCrop } from './core/image-crop.ts'
import { createStretch } from './core/stretch.ts'
import { createAlignBox } from './core/align-box.ts'
import {
  getClosest,
  getParents,
  mergeDeep
} from './common/util.ts'
import type { TextAttrsApi } from './core/text-attrs.ts'
import type { ElemGetSetApi } from './core/elem-get-set.ts'
import type { LayerOpsApi } from './core/layer-ops.ts'
import type { LayerBatchApi } from './core/layer-batch.ts'
import type { DrawContextApi } from './core/draw.ts'
import type { GroupOpsApi } from './core/group-ops.ts'
import type { PathMethodApi } from './core/path-method.ts'
import type { PathStateApi } from './core/path.ts'
import { attachApi } from './common/initGuard.ts'

import dataStorage from './core/dataStorage.ts'
import type { SnapConfig } from './core/snap-settings.ts'
import type { SnapMark } from './core/snap-overlay.ts'
import type { ProportionSnapGuides } from './core/proportions.ts'
import type { Drawing } from './core/draw.ts'
import type { Units } from './core/units.ts'
import type { StyleProps, BrushParams, XY, CanvasState, ElementAndBBox } from './core/canvas-state.ts'

const visElems =
  'a,circle,ellipse,foreignObject,g,image,line,path,polygon,polyline,rect,svg,switch,text,tspan,use'
const refAttrs = [
  'clip-path',
  'fill',
  'filter',
  'marker-end',
  'marker-mid',
  'marker-start',
  'mask',
  'se:head-end',
  'se:head-mid',
  'se:head-start',
  'se:fx-base',
  'stroke'
]

const THRESHOLD_DIST = 0.8
const STEP_COUNT = 10
const CLIPBOARD_ID = 'svgedit_clipboard'

// Public types (hosts, the editor and the facade files import them from here)
export interface SVGElementJSON {
  /** Set on the clipboard's copies of referenced defs (gradients, filters, …). */
  _defs?: boolean
  /** Set on a clipboard copy of an object that was inside a group: that group's matrix to the layer (`group-detach.ts`). */
  _frame?: [number, number, number, number, number, number]
  element: string
  attr: Record<string, string | number>
  curStyles?: boolean
  children?: SVGElementJSON[]
  namespace?: string
}

export interface Config extends SnapConfig {
  /** 'square' | 'isometric' | 'triangle' | 'perspective1' | 'perspective2'; set via the grid settings popover. */
  gridShape?: string
  /** Ruler guides are drawn; only `false` hides them. */
  showGuides?: boolean
  /** Ruler guides cannot be grabbed; only `true` locks them. */
  lockGuides?: boolean
  showRulers?: boolean
  /** Output viewBox + xmlns instead of fixed width / height. */
  dynamicOutput?: boolean
  /** Snap a dragged selection's bbox to the grid in wireframe mode. */
  wireframeSnapping?: boolean
  /** The Pen adds / deletes an anchor on a click on the selected path; only `false` turns it off. */
  penAutoEdit?: boolean
  /** The Pen shows a handle's length and angle while one is pulled; only `false` turns it off. */
  penReadout?: boolean
  /** Which objects a rubber band takes: `touch` (default), `enclose` or `direction` (core/hit.ts `MarqueeMode`). */
  marqueeMode?: string
  pencilStabilization?: number
  pencilFidelity?: number
  /** How many steps the undo history keeps; 0 keeps them all (`core/history-entry.ts`). */
  historySteps?: number
  /** About how much memory the undo history may take, in MB; 0 is no limit. */
  historyMemoryMB?: number
  canvasName?: string
  canvas_expansion?: number
  initFill?: {
    color?: string
    opacity?: number
  }
  initStroke?: {
    width?: number
    color?: string
    opacity?: number
  }
  text?: {
    stroke_width?: number
    font_size?: number
    font_family?: string
  }
  selectionColor?: string
  imgPath?: string
  extensions?: string[]
  initTool?: string
  wireframe?: boolean
  showlayers?: boolean
  no_save_warning?: boolean
  imgImport?: boolean
  baseUnit?: string
  snappingStep?: number
  gridSnapping?: boolean
  gridColor?: string
  dimensions?: [number, number]
  initOpacity?: number
  colorPickerCSS?: string | null
  initRight?: string
  initBottom?: string
  show_outside_canvas?: boolean
  selectNew?: boolean
}

export interface Resolution {
  w: number
  h: number
  zoom?: number
}

export interface BBox {
  x: number
  y: number
  width: number
  height: number
}

// History command types
export interface HistoryCommand {
  /** Only a `domless` command runs these (undo is by snapshot, see core/snapshot-history.ts) */
  apply(handler?: unknown, applyFunction?: () => void): void | true
  unapply(handler?: unknown, unapplyFunction?: () => void): void | true
  /** A command that changes no element (the canvas background is a preference) runs itself instead of a snapshot step. */
  domless?: boolean
  elements(): Element[]
  type(): string
  getText(): string
}

export type { HistoryEntry, HistoryLimits } from './core/history-entry.ts'

export type HistoryChangeKind = 'push' | 'undo' | 'redo' | 'jump' | 'reset' | 'merge' | 'trim'

export interface UndoManager {
  addCommandToHistory(cmd: HistoryCommand): void
  /** A step landed: push it under `label` (what `transact`, `edit` and every model step do); `elements` are what it changed, for the debug log. */
  record(label: string, elements?: () => Element[]): void
  /** Called once a step has landed (after folding and trimming). */
  onLanded: ((entry: import('./core/history-entry.ts').HistoryEntry) => void) | null
  /** Called after the stack, or where the drawing stands in it, changed. */
  onChange: ((kind: HistoryChangeKind) => void) | null
  /** What is selected, by id, and how to select ids again (undo and redo bring the selection back). */
  selection: { ids: () => string[], restore: (ids: string[]) => void } | null
  limits: import('./core/history-entry.ts').HistoryLimits
  /** Change the limits and let go of the steps that no longer fit. */
  setLimits(limits: Partial<import('./core/history-entry.ts').HistoryLimits>): void
  /** The steps, oldest first, and how many are applied (row 0 of a history view is the drawing before the first step). */
  getHistory(): { steps: readonly import('./core/history-entry.ts').HistoryEntry[], pointer: number }
  /** Changes whenever the steps or where the drawing stands in them does. */
  revision(): string
  /** What the steps keep in memory, estimated, in bytes. */
  getHistoryBytes(): number
  /** Run `fn` so the steps it records fold into the previous one with the same key and selection, within `limits.coalesceMs`. */
  coalesce<T>(key: string, fn: () => T): T
  /** Show the drawing as it was after `count` steps, in one patch. False when it is already there. */
  jumpTo(count: number): boolean
  /** Let go of the oldest steps that do not fit the limits; how many went. */
  trim(): number
  /** Debug hook, called after every command lands on the stack. */
  onPush: ((cmd: HistoryCommand) => void) | null
  /** Called after the stack was cleared. */
  onReset: (() => void) | null
  /** Undo / redo by model snapshot (core/snapshot-history.ts). */
  snapshots: import('./core/snapshot-history.ts').SnapshotHistory | null
  undo(): void
  redo(): void
  getUndoStackSize(): number
  getRedoStackSize(): number
  getNextUndoCommandText(): string
  getNextRedoCommandText(): string
  /** The command an undo would take back, or undefined. */
  topCommand(): HistoryCommand | undefined
  /** Forget what could be redone (a step taken back that should leave no trace). */
  discardRedo(): void
  /** The top command takes in the one below it (one step from before both to after both); false when it cannot. */
  mergeTop(): boolean
  resetUndoStack(): void
  beginUndoableChange(attrName: string, elems: Element[]): void
  /** What changed since `beginUndoableChange`; the caller records the step. `changes` is empty when nothing did. */
  finishUndoableChange(): { label: string, changes: Array<{ elem: Element, oldValues: Record<string, string | null> }> }
}

/** What an extension's hook returns (its shape is the extension's own). */
export type ExtensionResult = Record<string, unknown>
export interface RasterExportOptions {
  includeBg?: boolean
  bgcolor?: string
  crop?: { x: number, y: number, w: number, h: number } | null
  scale?: number
  avoidEvent?: boolean
}

/** What `rasterExport` resolves to (and the `exported` event carries). */
export interface RasterExportResult {
  datauri: string
  bloburl: string
  svg: string
  issues: string[]
  issueCodes: string[]
  type: string
  mimeType: string
  quality: number
  windowName: string
}

export type { ToolMods, ToolEvent, ToolSample, ToolContext, ToolOption, ToolOptionPreview, ToolDef } from './core/tool-registry.ts'
/** What `importSvgString` remembers per imported file, to reuse its `<symbol>`. */
export interface ImportEntry { symbol: Element, xform: string }

/** What the core modules give the canvas; each module owns its interface. */
type ModuleApis =
  SvgDefsApi &
  BlurEventApi &
  JsonApi &
  CoordsApi &
  RecalculateApi &
  BBoxUtilsApi &
  PathOffsetApi &
  PathSimplifyApi &
  DashFitApi &
  ArrowAlignApi &
  CornerRadiusApi &
  PathJoinApi &
  PathCutApi &
  GuidesApi &
  SegmentApi &
  CutterApi &
  TextPathApi &
  TextStyleApi &
  TaperStrokeApi &
  LiveEffectsApi &
  ObjectStateApi &
  DomUtilsApi &
  TextAttrsApi &
  GestureSessionApi &
  ToolRegistryApi &
  ElemGetSetApi &
  LayerOpsApi &
  LayerBatchApi &
  DrawContextApi &
  GroupOpsApi &
  SelectionApi &
  SelectedElemApi &
  ModelCommandsApi &
  PathMethodApi &
  PathStateApi &
  EventApi &
  SvgExecApi &
  SelectApi &
  UndoApi &
  TransactionApi &
  LiveStackApi &
  ArtBrushApi &
  BlendApi &
  PasteElemApi

/** The detail of the event `call()` dispatches: its argument, and what the last `bind()` handler returned. */
interface CallDetail { arg: unknown, result?: unknown }

/** An extension as `addExtension` registers it: its hooks by name (see `core/extension-hooks.ts`), `eventBased` ones get a DOM event instead. */
export interface ExtensionObject {
  name?: string
  eventBased?: boolean
  [hook: string]: unknown
}

/**
 * The main SvgCanvas class that manages all SVG-related functions.
 */
class SvgCanvas extends (EventTarget as new () => EventTarget & ModuleApis) {
  static $id = $id
  static $req = $req
  static $qq = $qq
  static $qa = $qa
  static scopedId = scopedId
  static scopedReq = scopedReq
  static scopedQq = scopedQq
  static scopedQa = scopedQa
  static $click = $click
  static encode64 = encode64
  static decode64 = decode64
  static mergeDeep = mergeDeep
  static getClosest = getClosest
  static getParents = getParents
  static blankPageObjectURL = blankPageObjectURL
  static Paint = Paint
  static getTypeMap = getTypeMap

  // Helpers the editor and the extensions call through the canvas (the same functions the statics above export).
  stringToHTML = stringToHTML
  insertChildAtIndex = insertChildAtIndex
  getClosest = getClosest
  getParents = getParents
  isLayer = draw.Layer.isLayer
  matrixMultiply = matrixMultiply
  hasMatrixTransform = hasMatrixTransform
  transformListToTransform = transformListToTransform
  declare convertToNum: Units['convertToNum']
  declare convertUnit: Units['convertUnit']
  declare isValidUnit: Units['isValidUnit']
  remapElementIdsAndRefs = remapElementIdsAndRefs
  getUrlFromAttr = getUrlFromAttr
  getHref = getHref
  setHref = setHref
  assignAttributes = assignAttributes
  cleanupElement = cleanupElement
  declare getTypeMap: Units['getTypeMap']
  NS = NS
  encode64 = encode64
  decode64 = decode64
  mergeDeep = mergeDeep

  $id = $id
  $req = $req
  $qq = $qq
  $qa = $qa
  $click = $click
  /** Snapping of the point a drawing tool places (`core/draw-snap.ts`). */
  declare drawSnap: import('./core/draw-snap.ts').DrawSnap
  /** Clip / mask / feather of the selection (`core/clip-mask.ts`). */
  declare clipMask: import('./core/clip-mask.ts').ClipMask
  declare transparency: import('./core/transparency.ts').Transparency
  declare grayscaleDrawing: import('./core/grayscale-drawing.ts').GrayscaleDrawing
  declare drawInside: import('./core/draw-inside.ts').DrawInside
  declare paintLayers: import('./core/paint-layers.ts').PaintLayers
  declare paintPreview: import('./core/paint-preview.ts').PaintPreview
  declare swatches: import('./core/swatches.ts').SwatchesApi
  declare currentPaint: CurrentPaint
  /** The outline of one object drawn above everything, for finding a covered one (`core/object-highlight.ts`). */
  declare objectHighlight: import('./core/object-highlight.ts').ObjectHighlight
  /** The key object of a multi-selection, the reference Align lines the others up to (core/key-object.ts). */
  /** Invert / step / by-kind selection commands (core/select-ops.ts). */
  declare selectOps: import('./core/select-ops.ts').SelectOps
  /** Group by Row / Column / Overlapping Objects (core/group-by.ts). */
  declare groupBy: import('./core/group-by.ts').GroupByApi
  declare keyObject: import('./core/key-object.ts').KeyObject
  /** Union / intersect / subtract / exclude / divide of two selected shapes (`core/boolean-ops.ts`). */
  declare booleanOps: import('./core/boolean-ops.ts').BooleanOps
  /** The image-crop session (`core/image-crop.ts`). */
  declare imageCrop: import('./core/image-crop.ts').ImageCrop
  /** Alt-drag stretch of a group without distorting its ends, and the selection's numeric size (`core/stretch.ts`). */
  declare stretch: import('./core/stretch.ts').Stretch
  /** The child a group is aligned and snapped by (`core/align-box.ts`). */
  declare alignBox: import('./core/align-box.ts').AlignBox
  /** Pointer-gesture state (rotate / resize / drag starts, alt-clone, pending new element, space-pan). */
  declare gesture: import('./core/gesture-state.ts').GestureState
  // Gesture state shared by the select / rotate / resize handlers (null / false outside a gesture)
  /** Set by the editor's snapping overlay; absent in a bare canvas. */
  /** Draw (or with `null` clear) the snap overlay: alignment lines, rings, gaps, labels (the smart-guides extension draws them; core/snap-overlay.ts). */
  declare showSnapOverlay?: (marks: readonly SnapMark[] | null) => void
  /** Snapping of moves, scales, turns and drawn points (`core/snap.ts`). */
  declare snap: import('./core/snap.ts').SnapApi
  // Resize gesture state
  /** The text-box resize in progress (its transaction stays open until mouse-up). */
  /** The live scale of a resize, for panels that show the in-progress size. */
  declare dragLiveResizeBox?: { left: number, top: number, width: number, height: number, tx: number, ty: number, sx: number, sy: number }
  // The live readout of a drag of the selection, for the position panels
  declare dragLiveMoveDelta?: { dx: number, dy: number } | null
  /** The repeatable delta for transformAgain. */
  declare lastMoveDelta?: { dx: number, dy: number }
  /** Set by the editor's guide overlays; absent in a bare canvas. */
  declare showSnapGuides?: (snap: ProportionSnapGuides | null) => void
  // Undo/Redo
  declare undoMgr: UndoManager
  /** Undo / redo by model snapshot (core/snapshot-history.ts). */
  declare snapshotHistory: import('./core/snapshot-history.ts').SnapshotHistory
  /** Announces `documentChanged` once per real change to the drawing (core/document-changes.ts, roadmap R8). */
  declare documentChanges: import('./core/document-changes.ts').DocumentChanges
  /** Structural health check of the current drawing (core/drawing-invariants.js); an empty list means healthy. */
  declare checkDrawing: () => Array<{ code: string, message: string, id?: string }>
  /** What a finished gesture left behind: `[]` when no gesture state outlived its gesture (core/gesture-state.ts, roadmap R9). */
  declare gestureLeftovers: () => string[]
  // Canvas properties
  declare contentW: number
  declare contentH: number
  // Text operations
  declare textActions: import('./core/text-actions.ts').TextActionsApi
  /** Interactive region-merge session over the given (or selected) elements. */
  declare shapeBuilder: import('./core/shape-builder.ts').ShapeBuilder
  // Events
  /** `modeChange` event dispatched by `setMode`. */
  declare modeEvent: CustomEvent<{ getMode: () => string }>
  declare pathActions: import('./core/path-actions.ts').PathActionsApi
  // --- attached by built-in extensions (absent when the extension is left out) ---
  declare setMirrorAxis?: (axis: 'v' | 'h' | null) => void
  declare getMirrorAxis?: () => 'v' | 'h' | null
  declare mirrorSelection?: () => void
  declare repeatSelection?: (params: { mode: string } & Record<string, unknown>) => void
  declare getRepeatParams?: () => Record<string, unknown> | null
  declare armRepeatCenterPick?: (onPicked: (x: number, y: number) => void) => void
  /** The host's debug-event sink, or null while the debug log is off. */
  declare _debugEventSink: ((event: string, detail?: object) => void) | null
  declare svgroot: SVGSVGElement
  declare curConfig: Config
  declare container: HTMLElement
  declare current_drawing_: Drawing
  declare cursorHintValue: string | null
  declare destroyAbort: AbortController
  declare interactionStyle: InteractionStyle
  /** the coordinate frames: screen, document units, the drawing space, an element's own (core/frames.ts, roadmap R12) */
  declare frames: Frames
  declare encodableFonts: Record<string, string>
  declare encodableImages: Record<string, string | false>
  declare extensions: Record<string, unknown>
  declare idprefix: string
  declare importIds: Record<string, ImportEntry>
  declare lastGoodImgUrl: string
  declare linkControlPoints: (linkPoints: boolean) => void
  declare nsMap: Record<string, string>
  /**
   * Set the blur (0: none) of an element wearing the effect composer's filter (shadow, outline, glow), inside that filter:
   * registered by the editor's composer (src/editor/extensions/fx-filter.ts), which owns the filter's chain.
   */
  declare composedFilterBlur?: (elem: Element, val: number) => void
  declare randIdsMode: number
  declare saveOptions: { round_digits: number, apply?: boolean, images?: string, [key: string]: unknown }
  declare scopeRoot: ParentNode | null
  declare state: CanvasState
  declare svgContent: SVGSVGElement
  declare svgdoc: Document
  declare units: Units

  parameter?: number
  nextParameter?: number

  /**
   * @param container The container HTML element that should hold the SVG root element
   * @param config An object that contains configuration data
   * @param scopeRoot Look elements up inside this root rather than the whole document
   */
  constructor (container: HTMLElement, config?: Partial<Config>, scopeRoot: ParentNode | null = null) {
    super()
    // Per-canvas unit conversion (rounding digits, base unit, `%` size, id lookup
    // all come from this canvas). Must exist before the core inits below read it.
    this.units = createUnits(this)
    this.cursorHintValue = null
    // the unit helpers are the canvas's own (their rounding digits and base unit come from it)
    this.convertToNum = this.units.convertToNum
    this.convertUnit = this.units.convertUnit
    this.isValidUnit = this.units.isValidUnit
    this.getTypeMap = this.units.getTypeMap
    // Tracks which `core/*.js` init() call last claimed each property name
    // on this instance, so a later call reusing the same name gets logged
    // instead of silently overwriting the earlier one.
    const initGuardRegistry = new Map()

    // initialize class variables
    this.importIds = {} // Object with IDs for imported files, to see if one was already added
    this.extensions = {} // Object to contain all included extensions
    this.idprefix = 'svg_' // Prefix string for element IDs
    this.encodableImages = {}
    this.encodableFonts = {} // { fontFamily: base64 woff2 } registry for embed-on-export
    this.saveOptions = { round_digits: 2 } // Object with save options

    this.curConfig = {
      // Default configuration options
      show_outside_canvas: true,
      selectNew: true,
      dimensions: [640, 480]
    }
    // Update config with new one if given
    if (config) {
      this.curConfig = mergeDeep(this.curConfig, config)
    }
    this.lastGoodImgUrl = `${this.curConfig.imgPath}/logo.svg` // String with image URL of last loadable image
    const { dimensions } = this.curConfig // Array with width/height of canvas

    const initConfig = this.curConfig as Config & Required<Pick<Config, 'initFill' | 'initStroke'>>
    // Object containing data for the currently selected styles
    const allProperties = {
      shape: ({
        fill:
          (initConfig.initFill.color === 'none' ? '' : '#') +
          initConfig.initFill.color,
        fill_paint: null,
        fill_opacity: initConfig.initFill.opacity,
        stroke:
          (initConfig.initStroke.color === 'none' ? '' : '#') +
          initConfig.initStroke.color,
        stroke_paint: null,
        stroke_opacity: initConfig.initStroke.opacity,
        stroke_width: initConfig.initStroke.width,
        stroke_dasharray: 'none',
        stroke_linejoin: 'miter',
        stroke_linecap: 'butt',
        opacity: this.curConfig.initOpacity
      } as StyleProps),
      text: null as unknown as StyleProps,
      brush: null as unknown as BrushParams
    }
    allProperties.text = mergeDeep({}, allProperties.shape)
    allProperties.text = mergeDeep(allProperties.text, {
      fill: '#000000',
      stroke_width: this.curConfig.text?.stroke_width,
      font_size: this.curConfig.text?.font_size,
      font_family: this.curConfig.text?.font_family
    })
    // Active brush-tool settings (session/tool state, not persisted to the
    // document — mirrors curShape/curText for the freehand brush tool).
    // `roundness`/`taperStart`/`taperEnd` are 0-100, `angle` is degrees,
    // `opacity`/`smoothness` are 0-1. Defaults are neutral (no taper, fully
    // round, full opacity) so a fresh brush draws a plain uniform stroke —
    // tapering/chiseling are opt-in via the settings popover.
    allProperties.brush = {
      ...paramsOf(DEFAULT_BRUSH),
      thickness: 6,
      angle: 45,
      roundness: 100,
      taperStart: 100,
      taperEnd: 100,
      opacity: 1,
      smoothness: 0.3,
      artBrush: ''
    } as BrushParams

    // Session/UI state, grouped by concern rather than as flat instance
    // properties. curConfig (persisted
    // config), DOM refs, and already-object-scoped subsystems (undoMgr,
    // selectorManager, pathActions, ...) are intentionally NOT here — they
    // stay top-level instance properties.
    this.gesture = createGestureState()
    this.state = ({
      zoom: {
        value: 1, // Float displaying the current zoom level (1 = 100%, .5 = 50%, etc.).
        rootSctm: null // Root Current Transformation Matrix in user units
      },
      selection: {
        elements: [], // Array with all the currently selected elements
        currentGroup: null, // pointer to current group (for in-group editing)
        rubberBox: null, // DOM element for selection rectangle drawn by the user
        bboxes: [] // Array of current BBoxes, used in getIntersectionList().
      },
      style: {
        shape: allProperties.shape, // Current shape style properties
        text: allProperties.text, // Current text style properties
        brush: allProperties.brush,
        properties: allProperties.shape // Current general properties
      },
      drawing: {
        started: false, // Boolean indicating whether or not a draw action has been started
        currentMode: 'select', // String indicating the current editor mode
        toolLocked: false, // Boolean: keep the active draw tool selected after each object (lock mode)
        textFreshCreate: false, // Boolean: the current text was just placed via the text tool (vs editing an existing one)
        currentResizeMode: 'none', // String with the current direction in which an element is being resized
        lastClickPoint: null, // Canvas point for the most recent right click
        freehand: {
          // Mouse events (at rest 0, like the gesture state: readers never see null)
          minx: 0,
          miny: 0,
          maxx: 0,
          maxy: 0
        },
        dAttr: null,
        startX: 0,
        startY: 0,
        rStartX: 0,
        rStartY: 0,
        sumDistance: 0,
        controllPoint1: { x: 0, y: 0 },
        controllPoint2: { x: 0, y: 0 },
        start: { x: 0, y: 0 },
        end: { x: 0, y: 0 },
        bSpline: { x: 0, y: 0 },
        nextPos: { x: 0, y: 0 }
      }
    } as CanvasState)

    // "document" element associated with the container (same as window.document using default svg-editor.js)
    // NOTE: This is not actually a SVG document, but an HTML document.
    this.svgdoc = window.document
    this.container = container
    // Resolve element lookups within the owning editor's container rather than
    // the whole document, so several editors can share the same fixed IDs
    // (svgcanvas, svgcontent, …) without colliding. Falls back to the global
    // document lookups when no scope root is supplied (e.g. standalone use).
    // initializeSvgCanvasMethods() above set the global $id/$qq/$qa; override
    // them here now that the scope root is known. core/event.js and the editor
    // extensions read these off the instance, so they inherit the scoping.
    this.scopeRoot = scopeRoot
    if (scopeRoot) {
      this.$id = scopedId(scopeRoot)
      this.$req = scopedReq(scopeRoot)
      this.$qq = scopedQq(scopeRoot)
      this.$qa = scopedQa(scopeRoot)
    }
    // This is a container for the document being edited, not the document itself.
    this.svgroot = svgRootElement(this.svgdoc, dimensions as [number, number])
    container.append(this.svgroot)
    // The actual element that represents the final output SVG element.
    this.svgContent = this.svgdoc.createElementNS(NS.SVG, 'svg') as unknown as SVGSVGElement
    clearSvgContentElement(this)
    // Current `draw.Drawing` object.
    this.randIdsMode = draw.RandomizeModes.LET_DOCUMENT_DECIDE // set by randomizeIds()
    this.current_drawing_ = new draw.Drawing(this.svgContent, this.idprefix, this.randIdsMode)

    // Created before the core inits so their document/window listeners can use its signal.
    this.destroyAbort = new AbortController()
    touchInit(this)
    this.frames = createFrames(this)
    // The editor's interaction state on the drawing, as CSS outside it (roadmap R11): only the layers that take presses do
    // (the current one, or every one in All Layers mode); the in-group dimming is marked by `draw.ts`.
    this.interactionStyle = createInteractionStyle(this.svgroot, () => this.svgContent ?? null, this.destroyAbort.signal)
    const layerGroups = (active: boolean): SVGGElement[] =>
      (this.current_drawing_?.all_layers ?? []).filter((l) => l.isActive() === active).map((l) => l.getGroup())
    this.interactionStyle.mark('layers-inactive', () => layerGroups(false), 'pointer-events: none')
    this.interactionStyle.mark('layers-active', () => layerGroups(true), 'pointer-events: all')
    this.svgroot.addEventListener(draw.LAYER_ACTIVATION_EVENT, () => this.interactionStyle.refresh(), { signal: this.destroyAbort.signal })

    attachApi(this, 'json', createJson(this), initGuardRegistry)
    attachApi(this, 'domUtils', createDomUtils(this), initGuardRegistry)
    attachApi(this, 'bboxUtils', createBBoxUtils(this), initGuardRegistry)
    attachApi(this, 'coords', createCoords(this), initGuardRegistry)
    attachApi(this, 'recalculate', createRecalculate(this), initGuardRegistry)
    attachApi(this, 'select', createSelect(this), initGuardRegistry)
    attachApi(this, 'undo', createUndo(this), initGuardRegistry)
    this.applyHistoryConfig()
    attachApi(this, 'transaction', createTransaction(this), initGuardRegistry)
    attachApi(this, 'gestureSession', createGestureSession(this), initGuardRegistry)
    attachApi(this, 'toolRegistry', createToolRegistry(this), initGuardRegistry)
    registerPenTool(this) // the Pen is the registered tool of mode `path` (core/pen-tool.ts)
    registerShapeTools(this) // the drag-drawn shapes (core/shape-tools.ts)
    /** Structural health check of the current drawing (empty = healthy); see core/drawing-invariants.js. */
    this.checkDrawing = () => checkDrawing(this.getSvgContent())
    this.gestureLeftovers = () => gestureLeftovers(this)
    attachApi(this, 'selection', createSelection(this), initGuardRegistry)

    this.nsMap = getReverseNS()
    // this.selectorManager is attached per-instance by selectInit()

    // this.pathActions is attached per-instance by pathActionsInit() (run inside pathModule.init)
    attachApi(this, 'path', pathModule.createPathState(this), initGuardRegistry)

    attachApi(this, 'event', createEvent(this), initGuardRegistry)
    registerMarqueeTool(this) // the rubber band's keys: the registered tool of mode `multiselect` (core/marquee-tool.ts)
    this.textActions = createTextActions(this)
    attachApi(this, 'svg', createSvgExec(this), initGuardRegistry)
    attachApi(this, 'svgDefs', createSvgDefs(this), initGuardRegistry)
    attachApi(this, 'draw', draw.createDrawContext(this), initGuardRegistry)
    attachApi(this, 'elemGetSet', elemGetSet.createElemGetSet(this), initGuardRegistry)

    // prevent links from being followed in the canvas
    const handleLinkInCanvas = (e: Event) => {
      e.preventDefault()
      return false
    }
    container.addEventListener('mousedown', this.mouseDownEvent)
    container.addEventListener('mousemove', this.mouseMoveEvent)
    $click(container, handleLinkInCanvas)
    container.addEventListener('dblclick', this.dblClickEvent)
    container.addEventListener('mouseup', this.mouseUpEvent)
    // A press released outside the canvas (over a panel, another drawing, or after its tab was hidden: roadmap R13) never
    // reached the canvas's own mouseup, so the gesture stayed open until the next press cancelled it and the move was lost.
    // The release finishes the press at the last point the canvas saw; a canvas no longer rendered cancels it instead.
    let lastClient: { x: number, y: number } | null = null
    container.addEventListener('mousemove', (e) => { lastClient = { x: e.clientX, y: e.clientY } })
    container.addEventListener('mousedown', (e) => { lastClient = { x: e.clientX, y: e.clientY } })
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2 || !lastClient || container.contains(e.target as Node | null)) return
      if (!this.getStarted() && !this.activeGesture?.()) return
      if (!container.isConnected || container.getClientRects().length === 0) {
        this.cancelGesture?.('focus lost')
        this.setStarted(false)
        return
      }
      // on the canvas, as its own release would be (the handlers read the target); it does not come back here
      container.dispatchEvent(new MouseEvent('mouseup', {
        bubbles: true,
        cancelable: true,
        clientX: lastClient.x,
        clientY: lastClient.y,
        button: e.button,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey
      }))
    }, { signal: this.destroyAbort.signal })
    container.addEventListener('mouseleave', this.mouseOutEvent)
    container.addEventListener('mousewheel', this.DOMMouseScrollEvent)
    container.addEventListener('DOMMouseScroll', this.DOMMouseScrollEvent)

    // Alias function
    this.linkControlPoints = this.pathActions.linkControlPoints

    attachApi(this, 'blur', createBlurEvent(this), initGuardRegistry)
    attachApi(this, 'selectedElem', createSelectedElem(this), initGuardRegistry)
    attachApi(this, 'modelCommands', createModelCommands(this), initGuardRegistry)
    this.booleanOps = createBooleanOps(this)
    attachApi(this, 'pathOffset', createPathOffset(this), initGuardRegistry)
    attachApi(this, 'pathSimplify', createPathSimplify(this), initGuardRegistry)
    attachApi(this, 'liveStack', createLiveStack(this), initGuardRegistry)
    attachApi(this, 'cornerRadius', createCornerRadius(this), initGuardRegistry)
    attachApi(this, 'taperStroke', createTaperStroke(this), initGuardRegistry)
    attachApi(this, 'artBrush', createArtBrush(this), initGuardRegistry)
    attachApi(this, 'blend', createBlend(this), initGuardRegistry)
    attachApi(this, 'objectState', createObjectState(this), initGuardRegistry)
    this.snap = createSnap(this)
    this.drawSnap = createDrawSnap(this)
    this.clipMask = createClipMask(this)
    this.transparency = createTransparency(this)
    this.grayscaleDrawing = createGrayscaleDrawing(this)
    this.drawInside = createDrawInside(this)
    this.paintLayers = createPaintLayers(this)
    this.paintPreview = createPaintPreview(this)
    this.swatches = createSwatches(this)
    this.currentPaint = createCurrentPaint(this)
    this.objectHighlight = createObjectHighlight(this)
    this.keyObject = createKeyObject(this)
    this.selectOps = createSelectOps(this)
    this.groupBy = createGroupBy(this)
    attachApi(this, 'guides', createGuides(this), initGuardRegistry)
    attachApi(this, 'dashFit', createDashFit(this), initGuardRegistry)
    attachApi(this, 'arrowAlign', createArrowAlign(this), initGuardRegistry)
    attachApi(this, 'pathJoin', createPathJoin(this), initGuardRegistry)
    attachApi(this, 'pathCut', createPathCut(this), initGuardRegistry)
    attachApi(this, 'liveEffects', createLiveEffects(this), initGuardRegistry)
    liveEffectsDistortInit()
    warpInit()
    distortInit()
    rotate3dInit()
    attachApi(this, 'textPath', createTextPath(this), initGuardRegistry)
    bindTextPathHandle(this)
    attachApi(this, 'textStyle', createTextStyle(this), initGuardRegistry)
    this.shapeBuilder = createShapeBuilder(this)
    attachApi(this, 'cutter', createCutter(this), initGuardRegistry)
    attachApi(this, 'segment', createSegment(this), initGuardRegistry)
    this.imageCrop = createImageCrop(this)
    this.stretch = createStretch(this)
    this.alignBox = createAlignBox(this)

    /**
     * Transfers sessionStorage from one tab to another.
     * @param ev Storage event.
     */
    const storageChange = (ev: StorageEvent): void => {
      if (!ev.newValue) return // This is a call from removeItem.
      if (ev.key === `${CLIPBOARD_ID}_startup`) {
        // Another tab asked for our sessionStorage.
        localStorage.removeItem(`${CLIPBOARD_ID}_startup`)
        this.flashStorage()
      } else if (ev.key === CLIPBOARD_ID) {
        // Another tab sent data.
        sessionStorage.setItem(CLIPBOARD_ID, ev.newValue)
      }
    }

    // Listen for changes to localStorage. Scoped to destroyAbort so a torn-down
    // instance (see destroy()) doesn't keep reacting to storage events, and
    // isn't kept alive for the life of the window by window's reference to
    // this closure.
    window.addEventListener('storage', storageChange, { signal: this.destroyAbort.signal })
    // Ask other tabs for sessionStorage (this is ONLY to trigger event).
    localStorage.setItem(`${CLIPBOARD_ID}_startup`, String(Math.random()))

    attachApi(this, 'paste', createPasteElem(this), initGuardRegistry)

    this.contentW = this.getResolution().w
    this.contentH = this.getResolution().h
    this.clear()

    // creates custom modeEvent for editor
    this.modeChangeEvent()
  } // End constructor

  /**
   * Tear down window-level listeners this instance registered (currently just
   * the storage listener above), so a closed drawing view doesn't keep its
   * entire SvgCanvas — and DOM subtree — reachable via a listener closure for
   * the life of the window. Call before discarding the instance.
   */
  destroy (): void {
    this.destroyAbort?.abort()
  }

  getSvgOption () {
    return this.saveOptions
  }

  setSvgOption (key: string, value: unknown) {
    this.saveOptions[key] = value
  }

  getSelectedElements () {
    return this.state.selection.elements
  }

  setSelectedElements (key: number, value: Element) {
    this.state.selection.elements[key] = value
  }

  setEmptySelectedElements () {
    this.state.selection.elements = []
  }

  getSvgRoot () {
    return this.svgroot
  }

  getDOMDocument () {
    return this.svgdoc
  }

  getDOMContainer () {
    return this.container
  }

  getCurConfig () {
    return this.curConfig
  }

  getCurrentDrawing () {
    return this.current_drawing_
  }

  getCurShape () {
    return this.state.style.shape
  }

  getBrushParams () {
    return this.state.style.brush
  }

  setBrushParams (params: Partial<BrushParams>) {
    Object.assign(this.state.style.brush, params)
    return this.state.style.brush
  }

  getCurrentGroup () {
    return this.state.selection.currentGroup
  }

  /**
   * Host-provided sink for discrete debug-log events — a complement to
   * getDebugSnapshot()'s polled state diff. The snapshot only ever sees
   * *state* (a grip left visible, a stale selector); it can't tell you what
   * input sequence produced it. This channel carries the sequence itself:
   * which node was grabbed, what a drag committed, an undo/redo firing —
   * see logDebugEvent()'s call sites (path-method.js's endChanges(),
   * path-actions.js's mouseDown/opencloseSubPath, undo.js's
   * handleHistoryEvent). Wired by Editor.js's setDebugLogger() alongside the
   * snapshot poller so both land in the same host log under one toggle.
   */
  setDebugEventSink (sink: ((event: string, detail?: object) => void) | null): void {
    this._debugEventSink = typeof sink === 'function' ? sink : null
  }

  /**
   * Forward one discrete debug event to the sink set via
   * setDebugEventSink(), or no-op if none is set (logging is off by
   * default, so every call site pays only this one property check).
   */
  logDebugEvent (event: string, detail: object): void {
    this._debugEventSink?.(event, detail)
  }

  /**
   * Read-only snapshot of internal visibility state that can desync from the
   * live model (selection box shown for a deselected element, path-node
   * grips left visible from a previously-edited path, group-context sibling
   * dimming not cleared on leaveContext(), a clip-path/mask reference whose
   * target no longer exists). Each subsection marks `stale` entries — state
   * that is currently rendered but no longer backed by the model — for a
   * debug-mode UI to surface. No side effects.
   */
  getDebugSnapshot (): object {
    const selectedIds = new Set(this.getSelectedElements().filter(Boolean).map((el) => el.id))

    const selectors = (this.selectorManager?.selectors ?? []).map((sel) => {
      const elemId = sel.selectedElement?.id ?? null
      const display = sel.selectorGroup?.getAttribute('display') ?? null
      return {
        id: sel.id,
        elemId,
        locked: sel.locked,
        display,
        stale: display === 'inline' && (!elemId || !selectedIds.has(elemId))
      }
    })

    const currentGroup = this.getCurrentGroup()
    const disabledElems = (this.getDisabledElems?.() ?? []).map((el) => ({
      id: el.id,
      opacity: el.getAttribute('opacity')
    }))

    const path = this.getPathObj?.()
    const pathElemId = path?.elem?.id ?? null
    const segCount = path?.segs?.length ?? 0
    const mode = this.getMode?.() ?? null
    const gripContainer = this.getElement('pathpointgrip_container')
    const GRIP_ID_RE = /^(pathpointgrip|ctrlpointgrip|ctrlLine|segline)_(\d+)(?:c[12])?$/
    const grips = []
    if (gripContainer) {
      for (const el of gripContainer.children) {
        const m = el.id.match(GRIP_ID_RE)
        if (!m) continue
        const index = Number(m[2])
        const display = el.getAttribute('display')
        // Grips are shared by index across every path, so `index < segCount`
        // can't tell the current path's own grip from one left over from a
        // previously edited path. Outside path/pathedit no grip should be
        // visible at all, whatever its index.
        const gripMode = mode === 'path' || mode === 'pathedit'
        const entry: { id: string; kind: string; index: number; display: string | null; stale: boolean; x?: number; y?: number } = {
          id: el.id,
          kind: m[1],
          index,
          display,
          stale: display === 'inline' && (!pathElemId || index >= segCount || !gripMode)
        }
        if (m[1] === 'pathpointgrip' && display === 'inline') {
          entry.x = Math.round(Number(el.getAttribute('x')))
          entry.y = Math.round(Number(el.getAttribute('y')))
        }
        grips.push(entry)
      }
    }

    // Masking/clipping: an element referencing a <mask>/<clipPath> by
    // url(#id) whose target no longer exists renders as if the attribute
    // weren't there at all -- no visual error, no console warning, just the
    // effect silently vanishing. Scoped to the whole document rather than
    // just the current selection, since a masking bug is just as likely to
    // be noticed on an element that isn't selected when this snapshot is
    // read. clip-mask.js always writes `url(#id)` (see performSet()), but a
    // hand-edited or externally loaded file could have a quoted id or some
    // other value (e.g. a CSS mask keyword) -- match defensively and skip
    // anything that isn't a url() reference.
    const REF_ATTR_RE = /^url\(["']?#([^"')]+)["']?\)$/
    const maskRefs: { id: string; attr: string; ref: string; refExists: boolean; refTag: string | null }[] = []
    this.svgContent?.querySelectorAll('[clip-path], [mask]').forEach((el) => {
      ;['clip-path', 'mask'].forEach((attr) => {
        const val = el.getAttribute(attr)
        const m = val && val.match(REF_ATTR_RE)
        if (!m) return
        const refElem = this.getElement(m[1])
        maskRefs.push({
          id: el.id,
          attr,
          ref: m[1],
          refExists: Boolean(refElem),
          refTag: refElem?.tagName ?? null
        })
      })
    })

    // How the selected elements are really painted (computed, so style sheets and preview overrides count): what a
    // shape that is selected but cannot be seen needs explained. `opacity` includes the ancestors'.
    const paint = this.getSelectedElements().filter((el): el is SVGElement => Boolean(el)).slice(0, 5).map((el) => {
      const style = getComputedStyle(el)
      let opacity = 1
      let hidden = false
      for (let node: Element | null = el; node && node !== this.svgContent; node = node.parentElement) {
        const own = getComputedStyle(node)
        opacity *= Number(own.opacity || 1)
        hidden ||= own.display === 'none'
      }
      const box = el.getBoundingClientRect()
      return {
        id: el.id,
        ...(hidden ? { hidden } : {}),
        visibility: style.visibility,
        opacity: Math.round(opacity * 100) / 100,
        fill: style.fill,
        fillOpacity: style.fillOpacity,
        stroke: style.stroke,
        strokeOpacity: style.strokeOpacity,
        strokeWidth: style.strokeWidth,
        size: [Math.round(box.width), Math.round(box.height)]
      }
    })

    return {
      selection: { selectedIds: [...selectedIds], selectors, paint },
      groupContext: {
        currentGroupId: currentGroup?.id ?? null,
        disabledElems,
        // the interaction sheet still dims, but no group is being edited (it was not refreshed)
        stale: !currentGroup && this.interactionStyle.text().includes('/* context-dim */')
      },
      pathEditing: { mode, pathElemId, segCount, grips },
      masking: { refs: maskRefs, stale: maskRefs.some((r) => !r.refExists) }
    }
  }

  getBaseUnit (): string {
    return this.curConfig.baseUnit as string
  }

  getHeight () {
    return Number(this.svgContent.getAttribute('height')) / this.state.zoom.value
  }

  getWidth () {
    return Number(this.svgContent.getAttribute('width')) / this.state.zoom.value
  }

  getRoundDigits () {
    return this.saveOptions.round_digits
  }

  getSnappingStep () {
    return this.curConfig.snappingStep
  }

  getGridSnapping () {
    return this.curConfig.gridSnapping
  }

  getGridShape () {
    return this.curConfig.gridShape || 'square'
  }

  getZoom () {
    return this.state.zoom.value
  }

  round (val: number) {
    const { value: zoom } = this.state.zoom
    return Number.parseInt(String(val * zoom)) / zoom
  }

  createSVGElement (jsonMap: SVGElementJSON) {
    return this.addSVGElementsFromJson(jsonMap)
  }

  getContainer () {
    return this.container
  }

  setStarted (s: boolean) {
    this.state.drawing.started = s
  }

  /**
   * Say what the pointer is over, for the editor to pick the tool's cursor by position (a pen end that a press would
   * carry on or join, a width point...). The editor owns the artwork: `hint` is a short name ('continue', 'join',
   * 'add', ...) or `null` for none. A mode change clears it. Only a change fires `cursorHint`.
   * @fires module:svgcanvas.SvgCanvas#event:cursorHint
   */
  setCursorHint (hint: string | null): void {
    const next = hint || null
    if (next === (this.cursorHintValue ?? null)) return
    this.cursorHintValue = next
    this.call('cursorHint', next)
  }

  getCursorHint () {
    return this.cursorHintValue ?? null
  }

  /**
   * The rubber-band rectangle; `null` until the selector manager has created it (path editing creates it on demand).
   */
  getRubberBox (): Element | null {
    return this.state.selection.rubberBox
  }

  /** The rubber-band rectangle for the gesture handlers, which only run once the selector manager has made it. */
  requireRubberBox (): Element {
    const box = this.state.selection.rubberBox
    if (!box) throw new Error('The rubber-band box does not exist yet')
    return box
  }

  setRubberBox (rb: Element | null) {
    this.state.selection.rubberBox = rb
    return this.state.selection.rubberBox
  }

  addPtsToSelection ({ closedSubpath, grips }: { closedSubpath: boolean, grips: unknown }): void {
    // TODO: Correct this:
    this.pathActions.canDeleteNodes = true
    this.pathActions.closed_subpath = closedSubpath
    this.call('pointsAdded', { closedSubpath, grips })
    this.call('selected', grips)
  }

  /**
   * @fires module:svgcanvas.SvgCanvas#event:changed
   */
  endChanges ({ label }: { label: string }): void {
    this.undoMgr.record(label)
  }

  getCurrentMode () {
    return this.state.drawing.currentMode
  }

  setCurrentMode (cm: string) {
    this.state.drawing.currentMode = cm
    return this.state.drawing.currentMode
  }

  getToolLocked () {
    return this.state.drawing.toolLocked
  }

  setToolLocked (b: boolean) {
    this.state.drawing.toolLocked = b
    return this.state.drawing.toolLocked
  }

  getTextFreshCreate () {
    return this.state.drawing.textFreshCreate
  }

  setTextFreshCreate (b: boolean) {
    this.state.drawing.textFreshCreate = b
    return this.state.drawing.textFreshCreate
  }

  setCurrentGroup (cg: Element | null) {
    this.state.selection.currentGroup = cg
    // leaving a mask's context ends its edit (core/mask-edit.ts)
    this.clipMask?.contextChanged(cg)
    // being inside a draw-inside group's art is drawing inside its base (core/draw-inside.ts)
    this.drawInside?.contextChanged(cg)
    // the in-group dimming follows the current group, whoever changes it (draw.ts marks it)
    this.interactionStyle?.refresh()
  }

  changeSvgContent () {
    this.call('changed', [this.svgContent])
  }

  getStarted () {
    return this.state.drawing.started
  }

  /**
   * The root's current transformation matrix. Typed non-null: the mouse handlers set it before they read it.
   */
  getrootSctm (): DOMMatrix | null {
    return this.state.zoom.rootSctm
  }

  /** The root matrix for the pointer handlers, which set it on the first mouse event before anything reads it. */
  requireRootSctm (): DOMMatrix {
    const matrix = this.state.zoom.rootSctm
    if (!matrix) throw new Error('The root screen matrix has not been set yet')
    return matrix
  }

  getStartX () {
    return this.state.drawing.startX
  }

  /** @param {number} value */
  setStartX (value: number) {
    this.state.drawing.startX = value
  }

  getStartY () {
    return this.state.drawing.startY
  }

  /** @param {number} value */
  setStartY (value: number) {
    this.state.drawing.startY = value
  }

  getRStartX () {
    return this.state.drawing.rStartX
  }

  getRStartY () {
    return this.state.drawing.rStartY
  }

  getCurrentResizeMode () {
    return this.state.drawing.currentResizeMode
  }

  getParameter () {
    return this.parameter as number
  }

  getNextParameter () {
    return this.nextParameter as number
  }

  getStepCount () {
    return STEP_COUNT
  }

  getThreSholdDist () {
    return THRESHOLD_DIST
  }

  getSumDistance () {
    return this.state.drawing.sumDistance
  }

  getStart (key: 'x' | 'y') {
    return this.state.drawing.start[key]
  }

  getEnd (key: 'x' | 'y') {
    return this.state.drawing.end[key]
  }

  getbSpline (key: 'x' | 'y') {
    return this.state.drawing.bSpline[key]
  }

  getNextPos (key: 'x' | 'y') {
    return this.state.drawing.nextPos[key]
  }

  getControllPoint1 (key: 'x' | 'y') {
    return this.state.drawing.controllPoint1[key]
  }

  getControllPoint2 (key: 'x' | 'y') {
    return this.state.drawing.controllPoint2[key]
  }

  getFreehand (key: 'minx' | 'miny' | 'maxx' | 'maxy') {
    return this.state.drawing.freehand[key]
  }

  getDrawing () {
    return this.getCurrentDrawing()
  }

  getDAttr () {
    return this.state.drawing.dAttr
  }

  getLastGoodImgUrl () {
    return this.lastGoodImgUrl
  }

  getCurText<K extends keyof StyleProps> (key: K) {
    return this.state.style.text[key] as StyleProps[K] | null
  }

  setDAttr (value: string | null) {
    this.state.drawing.dAttr = value
  }

  setEnd (key: 'x' | 'y', value: number) {
    this.state.drawing.end[key] = value
  }

  setControllPoint1 (key: 'x' | 'y', value: number) {
    this.state.drawing.controllPoint1[key] = value
  }

  setControllPoint2 (key: 'x' | 'y', value: number) {
    this.state.drawing.controllPoint2[key] = value
  }

  setParameter (value: number) {
    this.parameter = value
  }

  setStart (value: XY) {
    this.state.drawing.start = value
  }

  setRStartX (value: number) {
    this.state.drawing.rStartX = value
  }

  setRStartY (value: number) {
    this.state.drawing.rStartY = value
  }

  setSumDistance (value: number) {
    this.state.drawing.sumDistance = value
  }

  setbSpline (value: XY) {
    this.state.drawing.bSpline = value
  }

  setNextPos (value: XY) {
    this.state.drawing.nextPos = value
  }

  setNextParameter (value: number) {
    this.nextParameter = value
  }

  setCurText<K extends keyof StyleProps> (key: K, value: StyleProps[K] | null) {
    // what a new text takes: a family read from an old drawing or a preset is made valid CSS on the way in
    const next = key === 'font_family' && typeof value === 'string' ? cssFontFamily(value) : value
    this.state.style.text[key] = next as StyleProps[K]
  }

  setFreehand (key: 'minx' | 'miny' | 'maxx' | 'maxy', value: number) {
    this.state.drawing.freehand[key] = value
  }

  setCurBBoxes (value: ElementAndBBox[]) {
    this.state.selection.bboxes = value
  }

  getCurBBoxes () {
    return this.state.selection.bboxes
  }

  setRootSctm (value: DOMMatrix | null) {
    this.state.zoom.rootSctm = value
  }

  setCurrentResizeMode (value: string) {
    this.state.drawing.currentResizeMode = value
  }

  getLastClickPoint (key: 'x' | 'y') {
    // null until the first right-click: pasting by command/keyboard before that used to throw
    return this.state.drawing.lastClickPoint?.[key]
  }

  setLastClickPoint (value: XY | null) {
    this.state.drawing.lastClickPoint = value
  }

  getId () {
    return this.getCurrentDrawing().getId()
  }

  getNsMap () {
    return this.nsMap
  }

  getSvgOptionApply () {
    return this.saveOptions.apply
  }

  getSvgOptionImages () {
    return this.saveOptions.images
  }

  getEncodableImages (key: string) {
    return this.encodableImages[key]
  }

  setEncodableImages (key: string, value: string | false) {
    this.encodableImages[key] = value
  }

  getEncodableFonts () {
    return this.encodableFonts
  }

  setEncodableFont (family: string, base64: string) {
    this.encodableFonts[family] = base64
  }

  getVisElems () {
    return visElems
  }

  getIdPrefix () {
    return this.idprefix
  }

  getDataStorage () {
    return dataStorage
  }

  setZoom (value: number) {
    this.state.zoom.value = value
  }

  getImportIds (key: string | number) {
    return this.importIds[key]
  }

  setImportIds (key: string | number, value: ImportEntry) {
    this.importIds[key] = value
  }

  setSvgContent (value: SVGSVGElement) {
    this.svgContent = value
  }

  getrefAttrs () {
    return refAttrs
  }

  setCanvas (key: string, value: unknown) {
    (this as unknown as Record<string, unknown>)[key] = value
  }

  setCurProperties<K extends keyof StyleProps> (key: K, value: StyleProps[K] | null) {
    this.state.style.properties[key] = value as StyleProps[K]
  }

  getCurProperties<K extends keyof StyleProps> (key: K) {
    return this.state.style.properties[key] as StyleProps[K] | null
  }

  setCurShape<K extends keyof StyleProps> (key: K, value: StyleProps[K] | null) {
    this.state.style.shape[key] = value as StyleProps[K]
    if (key === 'fill' || key === 'stroke') this.currentPaint.keep(key, value)
  }

  getContentW () {
    return this.contentW
  }

  getContentH () {
    return this.contentH
  }

  getClipboardID () {
    return CLIPBOARD_ID
  }

  getSvgContent () {
    return this.svgContent
  }

  getExtensions () {
    return this.extensions as Record<string, ExtensionObject>
  }

  getSelector () {
    return this.SelectorClass
  }

  getMode () {
    return this.state.drawing.currentMode
  } // The current editor mode string

  getNextId (elemType: Element | string | null = null) {
    return this.getCurrentDrawing().getNextId(elemType as string | null)
  }

  getNextIdWithPrefix (prefix: string) {
    return this.getCurrentDrawing().getNextIdWithPrefix(prefix)
  }

  getNonceId (base: string) {
    return this.getCurrentDrawing().getNonceId(base)
  }

  /**
   * What is being edited or drawn belongs to the drawing it is in: end it before that drawing is replaced. An open gesture
   * is rolled back, node and text editing end, and the active tool drops its draft. The tool stays in hand
   * (`toolDocumentReplaced` starts it over once the new drawing is in).
   */
  endEditSessions (): void {
    this.cancelGesture?.('document replaced')
    try {
      this.pathActions.clear()
      this.textActions.clear()
    } catch (e) {
      warn('svgedit: ending the edit session failed; continuing', e, 'svgcanvas')
    }
    this.toolDocumentLeaving?.()
    this.imageCrop?.cancel()
  }

  /**
   * Sets the editor's mode to the given string.
   * @param name String with the new mode to change to
   */
  setMode (name: string): void {
    const previousMode = this.state.drawing.currentMode
    // The open gesture is rolled back by a change of mode (core/gesture-session.ts). Setting the mode already in effect is not
    // one: the editor re-arms the Select tool whenever the selection changes, which a press in select mode does.
    if (name !== previousMode) this.cancelGesture?.('mode switch')
    // Tear down any in-progress path/text edit before switching. These run
    // FIRST because clear() inspects the *current* (outgoing) mode to know what
    // to clean up. But a throw in here must never block the mode change below:
    // every toolbar tool routes through setMode(), so an exception in path/text
    // teardown would leave currentMode stuck on the old tool and make the whole
    // toolbar appear frozen (only a reload recovers) — the exact lockup users
    // hit when a path-edit session held a malformed/degenerate path. Isolate
    // each teardown so a failure is logged but the tool still switches.
    try {
      this.pathActions.clear(true)
    } catch (e) {
      warn('svgedit: pathActions.clear() failed during setMode; continuing', e, 'svgcanvas')
    }
    try {
      this.textActions.clear()
    } catch (e) {
      warn('svgedit: textActions.clear() failed during setMode; continuing', e, 'svgcanvas')
    }
    this.state.style.properties =
      this.state.selection.elements[0]?.nodeName === 'text'
        ? this.state.style.text
        : this.state.style.shape
    this.state.drawing.currentMode = name
    // the crop box belongs to its mode: any other one (a tool picked, a hotkey) drops it
    if (name !== 'imagecrop') this.imageCrop?.cancel()
    if (previousMode !== name) this.logDebugEvent('set-mode', { from: previousMode, to: name })
    this.setCursorHint(null)
    this.toolModeChanged?.(previousMode, name)

    // fires modeChange event for the editor (one event for all: hosts tell their own editor's apart by identity). A listener
    // may set the mode again while it is being dispatched (Puppet Warp commits its pose, which re-arms Select): the event
    // cannot be dispatched inside itself, so that one is sent once this one is done
    const event = this.modeEvent
    if (!event) return
    if (event.eventPhase) queueMicrotask(() => document.dispatchEvent(event))
    else document.dispatchEvent(event)
  }

  /**
   * Clears the current document. This is not an undoable action.
   * @fires module:svgcanvas.SvgCanvas#event:beforeClear|afterClear
   */
  clear (): void {
    this.call('beforeClear')
    // the group being edited goes with the drawing: left current, whatever is drawn next lands outside the document
    this.leaveContext()
    this.pathActions.clear()
    this.clearSelection()
    // clear the svgcontent node
    clearSvgContentElement(this)
    // the page is the blank one's size, not the last drawing's (the size is cached beside the attributes; updateCanvas
    // writes it back), and at 100% as a loaded drawing is
    const [width, height] = this.getCurConfig().dimensions as [number, number]
    this.contentW = width
    this.contentH = height
    this.setZoom(1)
    // create new document
    this.current_drawing_ = new draw.Drawing(this.svgContent, undefined, this.randIdsMode)
    // create empty first layer
    this.createLayer()
    // clear the undo stack
    this.undoMgr.resetUndoStack()
    // reset the selector manager
    this.selectorManager.initGroup()
    // reset the rubber band box
    this.state.selection.rubberBox = this.selectorManager.getRubberBandBox()
    this.call('documentReplaced')
    this.call('afterClear')
  }

  async addExtension (name: string, extInitFunc: (arg: object) => unknown, { importLocale }: { importLocale?: unknown, langParam?: string }): Promise<unknown> {
    if (typeof extInitFunc !== 'function') {
      throw new TypeError(
        'Function argument expected for `svgcanvas.addExtension`'
      )
    }
    if (name in this.extensions) {
      throw new Error(
        'Cannot add extension "' +
          name +
          '", an extension by that name already exists.'
      )
    }
    const argObj = {
      importLocale,
      svgroot: this.svgroot,
      svgContent: this.svgContent,
      nonce: this.getCurrentDrawing().getNonce(),
      selectorManager: this.selectorManager
    }
    const extObj = (await extInitFunc(argObj)) as Record<string, unknown> | null | undefined
    if (extObj) {
      extObj.name = name
      for (const [key, val] of Object.entries(extObj)) {
        if (typeof val === 'function' && !isExtensionHook(key) && !EXTENSION_LIFECYCLE_METHODS.includes(key)) {
          warn(`Extension "${name}" defines "${key}()", which is not a known hook`, undefined, 'extensions')
        }
      }
    }
    this.extensions[name] = extObj
    return this.call('extension_added', extObj)
  }

  /**
   * A freshly drawn element is in the drawing and not yet on the undo stack: record its creation. The one seam an extension
   * wraps to add to the same step (ext-mirror makes the twin first).
   */
  recordInserted (element: Element) {
    this.undoMgr.record(`Create ${element.tagName}`, () => [element])
  }

  call (ev: string, arg?: unknown) {
    if (ev === 'selected' && this._debugEventSink) {
      this.logDebugEvent('selection', {
        elems: ((arg ?? []) as Array<Element | null>).filter((el): el is Element => Boolean(el)).map(describeElement),
        mode: this.getMode?.()
      })
    }
    const evt = new CustomEvent<CallDetail>(ev, { detail: { arg } })
    this.dispatchEvent(evt)
    // `changed` says an edit happened; whether the drawing really differs is the announcer's to tell (core/document-changes.ts)
    if (ev === 'changed') this.documentChanges?.schedule()
    return evt.detail.result
  }

  /**
   * Attaches a callback function to an event. Multiple handlers may be bound
   * to the same event name — each fires in registration order, backed by the
   * native `EventTarget` this class extends (previously a single-slot
   * registry where a later `bind()` silently clobbered an earlier one).
   * @param ev String indicating the name of the event
   * @param f The callback function to bind to the event; its second parameter is the payload `call(ev, arg)` passes
   *   (there is no per-event payload table: the handler states the type it expects)
   */
  bind<Arg = unknown> (ev: string, f: (win: Window, arg: Arg) => unknown): void {
    this.addEventListener(ev, (e: Event) => {
      const { detail } = e as CustomEvent<CallDetail>
      detail.result = f(window, detail.arg as Arg)
    })
  }

  /**
   * Flash the clipboard data momentarily on localStorage so all tabs can see.
   */
  flashStorage (): void {
    const data = sessionStorage.getItem(CLIPBOARD_ID)
    if (data === null) return
    localStorage.setItem(CLIPBOARD_ID, data)
    setTimeout(() => {
      localStorage.removeItem(CLIPBOARD_ID)
    }, 1)
  }

  /**
   * Selects only the given elements, shortcut for `clearSelection(); addToSelection()`.
   * @param elems an array of DOM elements to be selected
   * @param showGrips Indicates whether the resize grips should be shown
   */
  selectOnly (elems: ArrayLike<Element>, showGrips?: boolean): void {
    this.clearSelection(true)
    this.addToSelection(elems, showGrips)
  }

  /**
   * Removes elements from the selection.
   * @param elemsToRemove An array of elements to remove from selection
   */
  removeFromSelection (elemsToRemove: Element[]): void {
    if (!this.state.selection.elements[0]) {
      return
    }
    if (!elemsToRemove.length) {
      return
    }

    // find every element and remove it from our array copy
    const newSelectedItems = []
    const len = this.state.selection.elements.length
    for (let i = 0; i < len; ++i) {
      const elem = this.state.selection.elements[i]
      if (elem) {
        // keep the item
        if (!elemsToRemove.includes(elem)) {
          newSelectedItems.push(elem)
        } else {
          // remove the item and its selector
          this.selectorManager.releaseSelector(elem)
        }
      }
    }
    // the copy becomes the master now
    this.state.selection.elements = newSelectedItems
    this.updateGroupSelector()
  }

  /**
   * Clears the selection, then adds all elements in the current layer to the selection.
   */
  selectAllInCurrentLayer (): void {
    const currentLayer = this.getCurrentDrawing().getCurrentLayer()
    if (currentLayer) {
      this.state.drawing.currentMode = 'select'
      const parent = this.state.selection.currentGroup ?? currentLayer
      // only objects, and only those the user can see: what a click or a marquee could take, so Delete removes nothing unseen
      this.selectOnly(Array.from(parent.children).filter((el) => isPanelObject(el) && !isObjectHidden(el)))
    }
  }

  getOpacity (): number {
    return this.state.style.shape.opacity as number
  }

  /**
   * Update configuration options with given values.
   * @param opts Object with options
   */
  setConfig (opts: Partial<Config>): void {
    Object.assign(this.curConfig, opts)
    this.applyHistoryConfig()
  }

  /** The undo history's limits follow the config (`historySteps`, `historyMemoryMB`); unset keeps the defaults. */
  applyHistoryConfig (): void {
    const { historySteps, historyMemoryMB } = this.curConfig
    this.undoMgr?.setLimits({
      ...(historySteps === undefined ? {} : { maxSteps: Number(historySteps) }),
      ...(historyMemoryMB === undefined ? {} : { maxBytes: Number(historyMemoryMB) * (1 << 20) })
    })
  }

  /**
   * @returns The current document title or an empty string if not found
   */
  getDocumentTitle (): string | void {
    return this.getTitle(this.svgContent)
  }

  getOffset () {
    return {
      x: Number(this.svgContent.getAttribute('x')),
      y: Number(this.svgContent.getAttribute('y'))
    }
  }

  getColor<K extends keyof StyleProps> (type: K): StyleProps[K] {
    return this.state.style.properties[type]
  }

  /**
   * @returns The current stroke-width value
   */
  getStrokeWidth (): number | string {
    return this.state.style.properties.stroke_width
  }

  /**
   * @returns current style options
   */
  getStyle (): StyleProps {
    return this.state.style.shape
  }

  /**
   * Sets the given opacity on the current selected elements (on a group's members when they are what carries it).
   */
  setOpacity (val: number): void {
    this.state.style.shape.opacity = val
    const selected = this.getSelectedElements().filter((el): el is Element => Boolean(el))
    const edits = selected.flatMap((el) => opacityEdits(el, val))
    if (edits.every(({ el }) => selected.includes(el))) {
      this.changeSelectedAttribute('opacity', val)
      return
    }
    const changing = edits.filter(({ el, value }) => el.getAttribute('opacity') !== value)
    this.setElementsAttributes('Change opacity', changing.map(({ el, value }) => ({ el, attrs: { opacity: value } })))
  }

  /**
   * Moves the opacity of each selected object by `delta` from what it is drawn with (a step of a mixed selection).
   */
  stepOpacity (delta: number): void {
    const edits = this.getSelectedElements().filter((el): el is Element => Boolean(el)).flatMap((el) => {
      const next = Math.min(1, Math.max(0, Math.round((drawnOpacity(el) + delta) * 10000) / 10000))
      return next === drawnOpacity(el) ? [] : opacityEdits(el, next)
    })
    this.setElementsAttributes('Change opacity', edits.map(({ el, value }) => ({ el, attrs: { opacity: value } })))
  }

  /**
   * @returns The opacity (0..1) the object is drawn with, as the Opacity field shows it
   */
  getDrawnOpacity (el: Element): number {
    return drawnOpacity(el)
  }

  /**
   * @returns the current fill opacity (a string once read from an element)
   */
  getFillOpacity (): number | string {
    return this.state.style.shape.fill_opacity
  }

  /**
   * @returns the current stroke opacity (a string once read from an element)
   */
  getStrokeOpacity (): number | string {
    return this.state.style.shape.stroke_opacity
  }

  /**
   * Sets the current fill/stroke opacity.
   * @param type String with "fill" or "stroke"
   * @param val number with the new opacity value
   * @param preventUndo Indicates whether or not this should be an undoable action
   */
  setPaintOpacity (type: string, val: number, preventUndo: boolean): void {
    (this.state.style.shape as unknown as Record<string, unknown>)[`${type}_opacity`] = val
    // the shapes the colour reaches (a group's, not the group: its own opacity loses to theirs)
    const elems = paintTargets(this.getSelectedElements(), type as PaintProperty)
    if (!preventUndo) {
      this.changeSelectedAttribute(`${type}-opacity`, val, elems)
    } else {
      this.changeSelectedAttributeNoUndo(`${type}-opacity`, val, elems)
    }
  }

  /**
   * Gets the `stdDeviation` blur value of the given element.
   * @param elem The element to check the blur value for
   * @returns stdDeviation blur attribute value (0 when unblurred)
   */
  getBlur (elem: Element): number | string {
    let val: number | string = 0
    if (elem) {
      const filterUrl = elem.getAttribute('filter')
      if (filterUrl) {
        const blur = this.getElement(`${elem.id}_blur`)
        if (blur) {
          val = (blur.firstChild as Element).getAttribute('stdDeviation') ?? 0
        } else {
          const filterElem = this.getRefElem(filterUrl)
          // The effect composer's filter (shadow / outline / glow) is not a
          // blur: a glow's feGaussianBlur must not read as the Blur value.
          const composed = filterElem?.hasAttribute('data-fx') || /_(fx|shadow)$/.test(filterElem?.id || '')
          // Its own blur is the primitive named `fx_blur` (the composer's blur slice).
          const blurElem = composed
            ? Array.from(filterElem?.querySelectorAll('feGaussianBlur') ?? []).find((el) => el.getAttribute('result') === 'fx_blur') ?? null
            : getFeGaussianBlur(filterElem)
          if (blurElem !== null) {
            val = blurElem.getAttribute('stdDeviation') ?? 0
          }
        }
      }
    }
    return val
  }

  /**
   * Sets a given URL to be a "last good image" URL.
   */
  setGoodImage (val: string): void {
    this.lastGoodImgUrl = val
  }

  /**
   * Returns the current drawing as raw SVG XML text.
   * @returns The current drawing as raw SVG XML text.
   */
  getSvgString (): string {
    this.saveOptions.apply = false
    return this.svgCanvasToString()
  }

  /**
   * This function determines whether to use a nonce in the prefix, when
   * generating IDs for future documents in SVG-Edit.
   * If you're controlling SVG-Edit externally, and want randomized IDs, call
   * this BEFORE calling `svgCanvas.setSvgString`.
   * @param enableRandomization If true, adds a nonce to the prefix. Thus
   * `svgCanvas.randomizeIds() <==> svgCanvas.randomizeIds(true)`
   */
  randomizeIds (enableRandomization: boolean): void {
    if (arguments.length > 0 && enableRandomization === false) {
      this.randIdsMode = draw.randomizeIds(false, this.getCurrentDrawing())
    } else {
      this.randIdsMode = draw.randomizeIds(true, this.getCurrentDrawing())
    }
  }

  /**
   * Convert selected element to a path, or get the BBox of an element-as-path.
   * @todo (codedread): Remove the getBBox argument and split this function into two.
   * @param elem The DOM element to be converted
   * @param getBBox Boolean on whether or not to only return the path's BBox
   * @returns If the getBBox flag is true, the resulting path's bounding box object.
   * Otherwise the resulting path element is returned.
   */
  convertToPath (elem?: Element, getBBox?: boolean): void | import('./core/bbox-utils.ts').BBoxObject | false | SVGPathElement | null {
    // if elems not given, recursively call convertPath for all selected elements.
    if (!elem) {
      const elems = this.state.selection.elements
      elems.forEach(el => {
        if (el) {
          this.convertToPath(el)
        }
      })
      return undefined
    }
    if (getBBox) {
      return getBBoxOfElementAsPath(
        elem,
        this.addSVGElementsFromJson,
        this.pathActions
      )
    }
    return convertToPath(elem, this) // call convertToPath from path-utils.js
  }

  /**
   * Removes all selected elements from the DOM and adds the change to the
   * history stack. Remembers removed elements on the clipboard.
   */
  cutSelectedElements (): void {
    this.copySelectedElements()
    this.deleteSelectedElements()
  }

  /**
   * Creates modeChange event, adds it as an svgCanvas property
   * **/
  modeChangeEvent () {
    const modeEvent = new CustomEvent('modeChange', { detail: { getMode: () => this.getMode() } })
    this.modeEvent = modeEvent
  }
} // End class

// attach utilities function to the class that are used by SvgEdit so
// we can avoid using the whole utilities.js file in svgEdit.js

export default SvgCanvas
