/**
 * Pattern paint: a fill or stroke that tiles a small motif (stripes, dots, a grid, a checkerboard) in two colours. A pattern is a
 * `<pattern>` in `<defs>` in user space, rotated by `patternTransform`, and carries the settings it was made from as
 * `se:pattern-params` (JSON), so the colour dialog can open it again; a viewer that ignores `se:` draws the same tiles.
 * The tile's contents are a pure function of the settings (`patternSpec`); `buildPattern` makes the element, `readPattern`
 * reads the settings back, `patternKey` is what makes two patterns the same one (the defs keep one per key).
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/color/src/lib.rs` (`Paint::Pattern`, a pattern
 * name and a placement transform) and `crates/doc/src/pattern.rs`, MIT OR Apache-2.0.
 * @module pattern-paint
 * @license MIT
 */

import { NS } from './namespaces.ts'

export const PATTERN_ATTR = 'se:pattern-params'

export const PATTERN_KINDS = ['stripes', 'dots', 'grid', 'checker'] as const
export type PatternKind = typeof PATTERN_KINDS[number]

export interface PatternParams {
  kind: PatternKind
  /** the motif's colour, `#rrggbb` */
  fg: string
  /** the ground, `#rrggbb` or `none` */
  bg: string
  /** the tile's side (a checkerboard's square), user units */
  size: number
  /** the motif's weight: a stripe's or line's width, a dot's diameter; ignored by a checkerboard */
  thickness: number
  /** degrees, the whole tiling turned */
  angle: number
}

export const DEFAULT_PATTERN: PatternParams = { kind: 'stripes', fg: '#2962ff', bg: '#ffffff', size: 12, thickness: 4, angle: 45 }

const HEX = /^#[0-9a-f]{6}$/i
const num = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback
}

/** Settings made valid: an unknown kind or colour falls back to the default, numbers are clamped (the weight to the tile). */
export const clampPattern = (p: Partial<PatternParams> | null | undefined): PatternParams => {
  const d = DEFAULT_PATTERN
  const kind = PATTERN_KINDS.find((k) => k === p?.kind) ?? d.kind
  const size = num(p?.size, 2, 500, d.size)
  return {
    kind,
    fg: typeof p?.fg === 'string' && HEX.test(p.fg) ? p.fg.toLowerCase() : d.fg,
    bg: p?.bg === 'none' ? 'none' : typeof p?.bg === 'string' && HEX.test(p.bg) ? p.bg.toLowerCase() : d.bg,
    size,
    thickness: num(p?.thickness, 0.5, size, Math.min(d.thickness, size)),
    angle: num(p?.angle, -360, 360, d.angle)
  }
}

export interface PatternShape { tag: 'rect' | 'circle', attrs: Record<string, string> }

const r3 = (n: number): string => String(Math.round(n * 1000) / 1000)

/** The tile: its attributes and its shapes, in paint order. */
export const patternSpec = (params: PatternParams): { attrs: Record<string, string>, shapes: PatternShape[] } => {
  const { kind, fg, bg, size: s, thickness: t, angle } = clampPattern(params)
  const w = kind === 'checker' ? s * 2 : s
  const attrs: Record<string, string> = { patternUnits: 'userSpaceOnUse', width: r3(w), height: r3(w) }
  if (angle) attrs.patternTransform = `rotate(${r3(angle)})`
  const shapes: PatternShape[] = []
  if (bg !== 'none') shapes.push({ tag: 'rect', attrs: { x: '0', y: '0', width: r3(w), height: r3(w), fill: bg } })
  const rect = (x: number, y: number, width: number, height: number): PatternShape => ({ tag: 'rect', attrs: { x: r3(x), y: r3(y), width: r3(width), height: r3(height), fill: fg } })
  if (kind === 'stripes') shapes.push(rect(0, 0, s, t))
  else if (kind === 'grid') shapes.push(rect(0, 0, s, t), rect(0, t, t, s - t))
  else if (kind === 'checker') shapes.push(rect(0, 0, s, s), rect(s, s, s, s))
  else shapes.push({ tag: 'circle', attrs: { cx: r3(s / 2), cy: r3(s / 2), r: r3(t / 2), fill: fg } })
  return { attrs, shapes }
}

/** What makes two patterns the same: their settings, normalised. */
export const patternKey = (params: PatternParams): string => JSON.stringify(clampPattern(params))

/** A `<pattern>` for `params` (with `id` when given). */
export const buildPattern = (doc: Document, params: Partial<PatternParams>, id?: string): SVGPatternElement => {
  const clean = clampPattern(params)
  const { attrs, shapes } = patternSpec(clean)
  const el = doc.createElementNS(NS.SVG, 'pattern') as SVGPatternElement
  if (id) el.setAttribute('id', id)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  el.setAttributeNS(NS.SE, PATTERN_ATTR, patternKey(clean))
  for (const sh of shapes) {
    const c = doc.createElementNS(NS.SVG, sh.tag)
    for (const [k, v] of Object.entries(sh.attrs)) c.setAttribute(k, v)
    el.append(c)
  }
  return el
}

/** The settings a `<pattern>` was made from, or null for a pattern some other program drew. */
export const readPattern = (el: Element | null | undefined): PatternParams | null => {
  const raw = el?.tagName === 'pattern' ? el.getAttribute(PATTERN_ATTR) : null
  if (!raw) return null
  try {
    const p = JSON.parse(raw) as Partial<PatternParams>
    return PATTERN_KINDS.includes(p.kind as PatternKind) ? clampPattern(p) : null
  } catch {
    return null
  }
}

/** The `<pattern>` in `defs` made from the same settings, or null. */
export const findPattern = (defs: ParentNode, params: PatternParams): SVGPatternElement | null => {
  const key = patternKey(params)
  return (Array.from(defs.querySelectorAll('pattern')) as SVGPatternElement[]).find((p) => p.getAttribute(PATTERN_ATTR) === key) ?? null
}
