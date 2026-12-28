/**
 * The session/UI state of one canvas (`svgCanvas.state`), grouped by concern: zoom, selection, current styles, history
 * scratch and the drawing gesture's working values. The shape only; the constructor in `svgcanvas.js` fills it in and
 * the `getX` / `setX` accessors over it live on the class.
 * @module canvas-state
 * @license MIT
 */
import type { BBox } from '../svgcanvas.ts'

export interface XY { x: number, y: number }

/** What the panels keep of the current paint (a `Paint`, or just `{ type: 'solidColor' }`). */
export interface PaintState { type: string }

/** An element and its stroked bounding box, as the rubber band caches them (`getIntersectionList`). */
export interface ElementAndBBox {
  elem: Element
  bbox: BBox | null
  /** the matrix of the space the element sits in, to content space (the shape test, `core/hit.ts`); absent: identity */
  toContent?: { a: number, b: number, c: number, d: number, e: number, f: number }
}

/** The current fill/stroke/text style (snake_case keys, as the editor's panels read them). */
export interface StyleProps {
  fill: string
  fill_paint: PaintState | null
  fill_opacity: number | string
  stroke: string
  stroke_paint: PaintState | null
  stroke_opacity: number | string
  stroke_width: number | string
  stroke_dasharray: string
  stroke_linejoin: string
  stroke_linecap: string
  opacity: number | string
  font_size?: number | string
  font_family?: string
  /** The palette slot the current paint was picked from, and its colour then (core/swatches.ts). */
  fill_swatch?: { id: string, color: string }
  stroke_swatch?: { id: string, color: string }
}

/** Active brush-tool settings (session state, not persisted). */
export interface BrushParams {
  thickness: number
  angle: number
  roundness: number
  taperStart: number
  taperEnd: number
  opacity: number
  smoothness: number
  /** 'calligraphic' | 'scatter' | 'bristle' | 'art' (the art brush picked in `artBrush`); core/brush-model.ts */
  kind?: string
  /** what the size / angle / roundness follow: 'fixed' | 'pressure' | 'tilt' | 'bearing' | 'random', and how far (core/brush-model.ts `Variation`) */
  sizeMode?: string
  sizeAmount?: number
  angleMode?: string
  angleAmount?: number
  roundMode?: string
  roundAmount?: number
  /** scatter: the gap between dots and how far they stray sideways, percent of the size */
  spacing?: number
  scatter?: number
  /** bristle: how many strands (percent) and how long they are (percent) */
  density?: number
  length?: number
  /** the library art brush the 'art' kind draws with */
  artBrush?: string
}

export interface CanvasState {
  zoom: { value: number, rootSctm: DOMMatrix | null }
  selection: {
    elements: Element[]
    currentGroup: Element | null
    rubberBox: Element | null
    bboxes: ElementAndBBox[]
  }
  style: { shape: StyleProps, text: StyleProps, brush: BrushParams, properties: StyleProps }
  drawing: {
    started: boolean
    currentMode: string
    toolLocked: boolean
    textFreshCreate: boolean
    currentResizeMode: string
    lastClickPoint: XY | null
    freehand: { minx: number, miny: number, maxx: number, maxy: number }
    dAttr: string | null
    startX: number
    startY: number
    rStartX: number
    rStartY: number
    sumDistance: number
    controllPoint1: XY
    controllPoint2: XY
    start: XY
    end: XY
    bSpline: XY
    nextPos: XY
  }
}
