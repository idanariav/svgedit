/**
 * Snapping settings: what the snap engine may snap to and how near a target pulls, read from the canvas config in one place
 * so a tool never reads a config key of its own. `smartSnapping` is the master switch (the toolbar button); the rest are
 * options of the Grid & snapping popover. Pure: `readSnapSettings(config)` fills every default, so an old preference set
 * (no `snap*` keys) behaves exactly as before the options existed. VectorCraft's `SnapSettings` / `ToolContext` are the model.
 * @module snap-settings
 * @license MIT
 */

/** The construction-angle sets a drawn point can land on, measured from the point it leaves (`off` = none). */
export type AngleSet = 'off' | '90' | '45' | '90-45' | '30-60' | '90-45-30'

/** The keys of `Config` the snap engine reads (all optional: a missing one takes its default). */
export interface SnapConfig {
  /** master switch; only `false` turns snapping off */
  smartSnapping?: boolean
  /** pull distance in screen pixels */
  snapTolerance?: number
  /** anchors, box corners / midpoints / centres */
  snapPoints?: boolean
  /** box edge and centre lines (alignment guides) */
  snapEdges?: boolean
  /** equal-gap guides between objects */
  snapSpacing?: boolean
  /** ruler guides and the page */
  snapGuides?: boolean
  /** path segments, perpendicular and tangent points */
  snapPaths?: boolean
  /** a word beside the target a point snapped to */
  snapLabels?: boolean
  /** construction angles while drawing */
  snapAngles?: AngleSet
  /** a move that comes back near where it began lands there */
  snapLastLocation?: boolean
  /** whole-pixel snapping, with the edits it applies to */
  pixelSnapping?: boolean
  pixelSnapDraw?: boolean
  pixelSnapMove?: boolean
  pixelSnapScale?: boolean
  /** which box align, distribute and snapping measure: with the stroke or without */
  alignBounds?: 'visual' | 'geometric'
}

export interface SnapSettings {
  enabled: boolean
  /** screen pixels */
  tolerance: number
  points: boolean
  edges: boolean
  spacing: boolean
  guides: boolean
  paths: boolean
  labels: boolean
  angles: AngleSet
  lastLocation: boolean
  pixel: { draw: boolean, move: boolean, scale: boolean }
  bounds: 'visual' | 'geometric'
}

/** The angles (degrees, in `[0, 180)`) of the rays a set draws from the point a line leaves. */
export const ANGLE_SETS: Record<AngleSet, readonly number[]> = {
  off: [],
  90: [0, 90],
  45: [45, 135],
  '90-45': [0, 45, 90, 135],
  '30-60': [30, 60, 120, 150],
  '90-45-30': [0, 30, 45, 60, 90, 120, 135, 150]
}

export const isAngleSet = (v: unknown): v is AngleSet => typeof v === 'string' && Object.prototype.hasOwnProperty.call(ANGLE_SETS, v)

/** Tolerance bounds in screen pixels: under 2 cannot be aimed at, over 24 grabs everything. */
export const TOLERANCE_RANGE = { min: 2, max: 24, default: 8 } as const

export const readSnapSettings = (config: SnapConfig | null | undefined): SnapSettings => {
  const c = config ?? {}
  const tol = Number(c.snapTolerance)
  const on = (v: boolean | undefined, dflt: boolean): boolean => (v === undefined ? dflt : v !== false && Boolean(v))
  return {
    enabled: c.smartSnapping !== false,
    tolerance: Number.isFinite(tol) && tol > 0 ? Math.min(TOLERANCE_RANGE.max, Math.max(TOLERANCE_RANGE.min, tol)) : TOLERANCE_RANGE.default,
    points: on(c.snapPoints, true),
    edges: on(c.snapEdges, true),
    spacing: on(c.snapSpacing, true),
    guides: on(c.snapGuides, true),
    paths: on(c.snapPaths, false),
    labels: on(c.snapLabels, true),
    angles: isAngleSet(c.snapAngles) ? c.snapAngles : '90-45',
    lastLocation: on(c.snapLastLocation, false),
    pixel: {
      draw: c.pixelSnapping === true && on(c.pixelSnapDraw, true),
      move: c.pixelSnapping === true && on(c.pixelSnapMove, true),
      scale: c.pixelSnapping === true && on(c.pixelSnapScale, true)
    },
    bounds: c.alignBounds === 'geometric' ? 'geometric' : 'visual'
  }
}
