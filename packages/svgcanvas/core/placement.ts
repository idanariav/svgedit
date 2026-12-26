/**
 * The placement policy (roadmap R12): where an element's position, size and turn are written, and what a move writes. An
 * axis-aligned map is baked into a shape's own coordinates (a group keeps it as its transform: its children are not
 * rewritten); a rotation stays a term, `rotate(angle cx cy)`, turned about the moved centre; anything else (a skew, a
 * rotation among other terms, a clipped or masked element, whose silhouette in `<defs>` is static) keeps one matrix in front
 * of its geometry. The drag, its preview and nudge all ask here, so they cannot disagree.
 *
 * Pure numbers on the model's attributes (a DOM element or a model element alike): no browser matrix, no DOM writes.
 * @module placement
 * @license MIT
 */
import SvgPath from 'svgpath'
import { parseMatrix, multiply } from './model/matrix.ts'
import type { Matrix6 } from './model/matrix.ts'
import type { ModelElement, ModelNode } from './model/node.ts'
import { setAttr, element } from './model/node.ts'
import { findById, pathOfId, sameLayout, setAttrsById, withChildren } from './model/edit.ts'
import { rotationFirst } from './rotation-first.ts'

/**
 * An affine map without rotation or skew: x' = a x + e, y' = d y + f (what a move, a resize and a flip are, composed). Pure
 * numbers: no browser matrix, so it runs the same in Node.
 */
export interface Affine { a: number, d: number, e: number, f: number }
/**
 * What a drag knows of an element: its transform as an `Affine`, or, for one turned by `rotate(angle cx cy)`, the identity and
 * that rotation (for a group, `rotate(angle cx cy)` followed by the translation or scale it keeps for its position, which is the `Affine`).
 */
export type DragEntry = Affine & { rot?: { angle: number, cx: number, cy: number }, matrix?: Matrix6, scratch?: boolean, stroke?: Record<string, string>, anchored?: Anchored }
/** What a resize of a `<text>` or `<use>` needs of it, measured when the gesture begins: its own box and its font size. */
export interface Anchored { box: { x: number, y: number, width: number, height: number }, fontSize: number }

export const IDENTITY_AFFINE: Affine = { a: 1, d: 1, e: 0, f: 0 }
const IDENTITY = IDENTITY_AFFINE
/** `outer` applied after `inner`. */
export const composeAffine = (outer: Affine, inner: Affine): Affine => ({
  a: outer.a * inner.a, d: outer.d * inner.d, e: outer.a * inner.e + outer.e, f: outer.d * inner.f + outer.f
})
const compose = composeAffine

/**
 * The map a transform attribute makes when it is only translations, scalings and rotation-free matrices (`translate`,
 * `scale`, `matrix`), in the order SVG applies them (the last term first); null for anything else (a rotation, a skew).
 */
export const parseAffine = (transform: string | null): Affine | null => {
  let rest = (transform ?? '').trim()
  let out = IDENTITY
  while (rest) {
    const term = /^(translate|scale|matrix)\(([^)]*)\)\s*/.exec(rest)
    if (!term) return null
    const v = term[2].split(/[\s,]+/).filter(Boolean).map(Number)
    if (!v.length || !v.every(Number.isFinite)) return null
    let next: Affine
    if (term[1] === 'translate') next = { a: 1, d: 1, e: v[0], f: v[1] ?? 0 }
    else if (term[1] === 'scale') next = { a: v[0], d: v[1] ?? v[0], e: 0, f: 0 }
    else if (v.length === 6 && v[1] === 0 && v[2] === 0) next = { a: v[0], d: v[3], e: v[4], f: v[5] }
    else return null
    out = compose(out, next)
    rest = rest.slice(term[0].length)
  }
  return out
}

/** An inherited presentation value of a DOM element: its own attribute, else the nearest ancestor's. */
const inherited = (el: Element, name: string): string | null => {
  for (let at: Element | null = el; at && at.tagName !== 'svg'; at = at.parentElement) {
    const value = at.getAttribute(name)
    if (value !== null && value !== 'inherit') return value
  }
  return null
}

/**
 * The `stroke-width` that keeps an element's stroke looking the same when a bake folds the scale of `own` (the transform
 * the element had before the gesture) into its geometry: the transform scaled the stroke, the rewritten coordinates do
 * not. An empty record when there is nothing to keep (no scale, no stroke, a group, whose transform stays).
 */
export const strokeForBake = (el: Element, own: Affine): Record<string, string> => {
  const scale = Math.sqrt(Math.abs(own.a * own.d))
  if (!(scale > 0) || Math.abs(scale - 1) < 1e-9 || ['g', 'a', 'switch'].includes(el.tagName)) return {}
  const computed = el.isConnected && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null
  const stroke = computed?.stroke || inherited(el, 'stroke')
  if (!stroke || stroke === 'none') return {}
  const width = parseFloat(computed?.strokeWidth || inherited(el, 'stroke-width') || '1')
  if (!Number.isFinite(width)) return {}
  return { 'stroke-width': String(Number((width * scale).toFixed(6))) }
}

/** The few things `affineEdit` reads of an element, from a DOM element or from a model element alike. */
const attrHost = (el: Element | ModelElement): { tagName: string, get: (name: string) => string | null, has: (name: string) => boolean, names: string[] } => {
  if ('kind' in el) {
    const get = (name: string): string | null => el.attrs.find((a) => a.name === name)?.value ?? null
    return { tagName: el.name, get, has: (name) => get(name) !== null, names: el.attrs.map((a) => a.name) }
  }
  return { tagName: el.tagName, get: (name) => el.getAttribute(name), has: (name) => el.hasAttribute(name), names: Array.from(el.attributes, (a) => a.name) }
}

/** The coordinates a plain shape is positioned by, and the axis each one moves along. */
const POINT_ATTRS: Record<string, Array<[string, 'x' | 'y']>> = {
  rect: [['x', 'x'], ['y', 'y']],
  image: [['x', 'x'], ['y', 'y']],
  foreignObject: [['x', 'x'], ['y', 'y']],
  circle: [['cx', 'x'], ['cy', 'y']],
  ellipse: [['cx', 'x'], ['cy', 'y']],
  line: [['x1', 'x'], ['x2', 'x'], ['y1', 'y'], ['y2', 'y']],
  polyline: [],
  polygon: [],
  path: [],
  g: [],
  a: []
}
const NUMBER = /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i

/**
 * The attributes that take this element through `map` (its own coordinates and sizes changed, the `transform` dropped), or
 * null when that is not all it takes: a clip, mask or feature data (arrow trim, effects…) that reacts through the DOM path,
 * a value with units, a flip of something that needs a matrix or a gradient flip, a circle scaled unevenly.
 */
export const affineEdit = (target: Element | ModelElement, map: Affine): Record<string, string | null> | null => {
  const el = attrHost(target)
  if (el.has('clip-path') || el.has('mask')) return null
  if (el.names.some((n) => n.startsWith('se:') || n.startsWith('data-se'))) return null
  const points = POINT_ATTRS[el.tagName]
  if (!points) return null
  const flips = map.a < 0 || map.d < 0
  if (flips && (el.tagName === 'image' || /url\(/.test(`${el.get('fill')}${el.get('stroke')}`))) return null
  const get = (name: string): number | null => {
    const raw = el.get(name)
    if (raw === null) return 0
    return NUMBER.test(raw) ? parseFloat(raw) : null
  }
  const set: Record<string, string | null> = {}
  const point = (xn: string, yn: string): [number, number] | null => {
    const x = get(xn)
    const y = get(yn)
    return x === null || y === null ? null : [map.a * x + map.e, map.d * y + map.f]
  }
  switch (el.tagName) {
    case 'rect': case 'image': case 'foreignObject': {
      const w = get('width')
      const h = get('height')
      const p = point('x', 'y')
      if (w === null || h === null || !p) return null
      const sw = map.a * w
      const sh = map.d * h
      set.x = String(p[0] + Math.min(0, sw))
      set.y = String(p[1] + Math.min(0, sh))
      if (el.has('width') || map.a !== 1) set.width = String(Math.abs(sw))
      if (el.has('height') || map.d !== 1) set.height = String(Math.abs(sh))
      break
    }
    case 'ellipse': {
      const rx = get('rx')
      const ry = get('ry')
      const c = point('cx', 'cy')
      if (rx === null || ry === null || !c) return null
      set.cx = String(c[0])
      set.cy = String(c[1])
      set.rx = String(Math.abs(map.a * rx))
      set.ry = String(Math.abs(map.d * ry))
      break
    }
    case 'circle': {
      const r = get('r')
      const c = point('cx', 'cy')
      if (r === null || !c || Math.abs(map.a) !== Math.abs(map.d)) return null
      set.cx = String(c[0])
      set.cy = String(c[1])
      set.r = String(Math.abs(map.a * r))
      break
    }
    case 'line': {
      const p1 = point('x1', 'y1')
      const p2 = point('x2', 'y2')
      if (!p1 || !p2) return null
      set.x1 = String(p1[0])
      set.y1 = String(p1[1])
      set.x2 = String(p2[0])
      set.y2 = String(p2[1])
      break
    }
    case 'polyline': case 'polygon': {
      const nums = (el.get('points') ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number)
      if (nums.length < 2 || nums.length % 2 || !nums.every(Number.isFinite)) return null
      const out: string[] = []
      for (let i = 0; i < nums.length; i += 2) out.push(`${map.a * nums[i] + map.e},${map.d * nums[i + 1] + map.f}`)
      set.points = out.join(' ')
      break
    }
    case 'path': {
      // a path that keeps parameters of its own beside `d` (an arc's centre and radii…) is edited where it owns them
      if (el.names.some((n) => n.startsWith('data-') && n !== 'data-freehand')) return null
      const d = el.get('d')
      if (!d) return null
      try {
        set.d = new SvgPath(d).scale(map.a, map.d).translate(map.e, map.f).round(6).toString()
      } catch {
        return null
      }
      break
    }
    case 'g': case 'a': case 'switch': {
      // a group keeps the map as its own transform (what is inside it is not rewritten)
      const identity = map.a === 1 && map.d === 1 && map.e === 0 && map.f === 0
      set.transform = identity ? null : `matrix(${map.a} 0 0 ${map.d} ${map.e} ${map.f})`
      return set
    }
    default: return null
  }
  if (el.has('transform')) set.transform = null
  return set
}

/** `affineEdit` for a move by (mx, my) on top of the translation or scale the element's transform already is. */
export const translationEdit = (el: Element, mx: number, my: number): Record<string, string | null> | null => {
  const own = parseAffine(el.getAttribute('transform'))
  const set = own ? affineEdit(el, compose({ a: 1, d: 1, e: mx, f: my }, own)) : null
  return set && own ? { ...set, ...strokeForBake(el, own) } : set
}

const ROTATE = /^rotate\(\s*(-?[\d.eE+-]+)[\s,]+(-?[\d.eE+-]+)[\s,]+(-?[\d.eE+-]+)\s*\)\s*(.*)$/
const isGroupTag = (tag: string): boolean => tag === 'g' || tag === 'a'
/** It keeps data of a feature (arrow trim, effects, …) that a rewrite of its geometry would have to follow. */
const hasFeatureData = (el: Element): boolean => Array.from(el.attributes).some((a) => a.name.startsWith('se:') || a.name.startsWith('data-se'))

/**
 * A drag entry for an element turned by `rotate(angle cx cy)` first, or null. A shape has nothing after the rotation (its
 * position is its geometry); a group may keep its position as a translation or scale after it (its children are not rewritten).
 */
export const turnedEntry = (el: Element): DragEntry | null => {
  const turned = ROTATE.exec((el.getAttribute('transform') ?? '').trim())
  if (!turned) return null
  const rest = turned[4] ? (isGroupTag(el.localName) ? parseAffine(turned[4]) : null) : IDENTITY
  return rest && { ...rest, rot: { angle: Number(turned[1]), cx: Number(turned[2]), cy: Number(turned[3]) } }
}

/**
 * A drag entry for an element whose move goes in front of its transform as a matrix. A leading `rotate(angle cx cy)` stays the
 * readable turn (`rot`), and the move goes in front of what follows it (`matrix`): `T(d) · R(c) · M = R(c + d) · (T(d) · M)`.
 * Folded into one bare matrix, a turned shape's move once hid its turn (a flipped turned rect, moved, read 0°).
 */
const matrixEntry = (el: Element): DragEntry | null => {
  const transform = (el.getAttribute('transform') ?? '').trim()
  const lead = ROTATE.exec(transform)
  const own6 = parseMatrix(lead ? lead[4] : transform)
  if (!own6) return null
  return lead ? { ...IDENTITY, matrix: own6, rot: { angle: Number(lead[1]), cx: Number(lead[2]), cy: Number(lead[3]) } } : { ...IDENTITY, matrix: own6 }
}

const isPosition = (node: Element): boolean =>
  ['x', 'y'].every((n) => !node.hasAttribute(n) || NUMBER.test(node.getAttribute(n) as string)) && Array.from(node.children).every(isPosition)

/**
 * Whether a `<text>` can take a move in its own `x` / `y` and its rows': not when they are lists or have units (one number
 * cannot say them), nor on a path (its `x` slides along the rail). Every writer of a text's position asks this one.
 */
export const takesPositions = (text: Element): boolean => isPosition(text) && !text.querySelector('textPath')

/**
 * The entry of a `<text>` or `<use>` move. A text takes the move in its own `x` / `y` (and its rows'), with a turn kept as
 * the leading `rotate()`. A text on a path, scaled, skewed or positioned by lists or units, and any `<use>` (its `x` / `y`
 * stay where the reference was placed), take a matrix in front instead. Null for a transform that hides a turn or a skew
 * (a `rotate()` behind another term, or inside a matrix): the gesture restates it rotation-first and writes it itself.
 */
const planAnchored = (el: Element): DragEntry | null => {
  const transform = (el.getAttribute('transform') ?? '').trim()
  const fixed = el.hasAttribute('clip-path') || el.hasAttribute('mask')
  if (!fixed && !ROTATE.test(transform)) {
    // a skew along x alone is no turn: the move goes in front of its matrix
    const m = parseMatrix(transform)
    if (/rotate\(/.test(transform) || (m && (Math.abs(m[1]) > 1e-9 || (m[0] < 0 && m[3] < 0)))) return null
  }
  if (el.localName === 'text' && !fixed && takesPositions(el)) {
    const turned = ROTATE.exec(transform)
    if (turned) {
      if (!turned[4]) return { ...IDENTITY, rot: { angle: Number(turned[1]), cx: Number(turned[2]), cy: Number(turned[3]) } }
    } else {
      const own = parseAffine(transform)
      if (own && own.a === 1 && own.d === 1) return own
    }
  }
  return matrixEntry(el)
}

/**
 * The entry of a `<text>` or `<use>` resize: what a move takes, else a matrix, with the box and font size the scale is
 * measured by. A text takes a matrix too when its font size is not the plain number it is drawn at (units, a stylesheet).
 */
const planScale = (el: Element): DragEntry | null => {
  const box = (el as SVGGraphicsElement).getBBox?.()
  if (!box) return null
  const fontSize = el.localName === 'text' ? parseFloat(getComputedStyle(el).fontSize) : 0
  const stated = el.getAttribute('font-size')
  const plain = !stated || (NUMBER.test(stated) && Math.abs(parseFloat(stated) - fontSize) < 0.01)
  const entry = (plain ? planAnchored(el) : null) ?? matrixEntry(el)
  return entry && { ...entry, anchored: { box: { x: box.x, y: box.y, width: box.width, height: box.height }, fontSize } }
}

/** The transform of an entry's element as one matrix: its leading rotate() and what follows it. */
const entryMatrix = (entry: DragEntry): Matrix6 => {
  const own: Matrix6 = entry.matrix ?? [entry.a, 0, 0, entry.d, entry.e, entry.f]
  return entry.rot ? multiply(turnMatrix(entry.rot), own) : own
}

/** `rotate(angle cx cy)` as a matrix. */
export const turnMatrix = ({ angle, cx, cy }: { angle: number, cx: number, cy: number }): Matrix6 => {
  const rad = angle * Math.PI / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy]
}

/** The lengths a text's look is made of, besides its positions. Relative ones (`em`, `%`) follow the font size by themselves. */
const TEXT_LENGTHS = new Set(['dx', 'dy', 'font-size', 'letter-spacing', 'word-spacing', 'baseline-shift', 'textLength',
  'se:wrap-width', 'se:wrap-height', 'se:inset', 'se:gutter', 'se:wrap-poly'])
/** A number that no relative unit follows. */
const ABSOLUTE = /-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?(?!\d|\.|em|ex|%)/gi

/** A length attribute's value scaled by `s` (its relative units are left alone), or null for an attribute that is no text length. */
export const scaledTextLength = (name: string, value: string, s: number): string | null =>
  TEXT_LENGTHS.has(name) ? value.replace(ABSOLUTE, (v) => String(round6(Number(v) * s))) : null

/** A text (or a row of it) scaled by `s`, its positions then shifted by (e, f). */
const scaledText = (node: ModelElement, s: number, e: number, f: number, fontSize: number | null): ModelElement => {
  let out = node
  for (const { name, value } of node.attrs) {
    const scaled = scaledTextLength(name, value, s)
    if (scaled !== null) out = setAttr(out, name, scaled)
  }
  for (const [name, by] of [['x', e], ['y', f]] as const) {
    const was = node.attrs.find((a) => a.name === name)?.value
    if (was !== undefined || fontSize !== null) out = setAttr(out, name, String(round6(Number(was ?? 0) * s + by)))
  }
  // the text itself says its size from now on, also when it inherited it
  if (fontSize !== null) out = setAttr(out, 'font-size', String(round6(fontSize * s)))
  const children = out.children.map((c: ModelNode) => (c.kind === 'element' ? scaledText(c, s, e, f, null) : c))
  return children.every((c, i) => c === out.children[i]) ? out : element(out.name, out.attrs, children)
}

const replaceElement = (root: ModelElement, id: string, next: ModelElement): ModelElement => {
  const path = pathOfId(root, id) as number[]
  // the same element with other attributes and positions: every id stays where it was
  return sameLayout(root, withChildren(root, path.slice(0, -1), (children) => children.map((c, i) => (i === path[path.length - 1] ? next : c))))
}

/**
 * The drawing with the `<text>` or `<use>` `id` scaled by `map`, a scale in its parent's coordinates (uniform for a text). A
 * text placed by its coordinates takes it in its positions, sizes and font size, a turn staying the leading `rotate()`
 * about its new middle; anything else takes it in its transform, `rotate() matrix()`.
 */
export const scaleElement = (root: ModelElement, id: string, entry: DragEntry, map: Matrix6): ModelElement | null => {
  const node = findById(root, id)
  if (!node || !entry.anchored) return null
  const { box, fontSize } = entry.anchored
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const whole = multiply(map, entryMatrix(entry))
  if (node.name !== 'text' || entry.matrix) {
    const value = rotationFirst({ a: whole[0], b: whole[1], c: whole[2], d: whole[3], e: whole[4], f: whole[5] }, mid, entry.rot?.angle ?? 0)
    return setAttrsById(root, id, { transform: value || null })
  }
  // the scale, and where the text's middle lands: it is turned about that point
  const s = Math.hypot(map[0], map[1])
  const cx = whole[0] * mid.x + whole[2] * mid.y + whole[4]
  const cy = whole[1] * mid.x + whole[3] * mid.y + whole[5]
  const turn = entry.rot ? `rotate(${entry.rot.angle} ${round6(cx)} ${round6(cy)})` : null
  return replaceElement(root, id, setAttr(scaledText(node, s, cx - s * mid.x, cy - s * mid.y, fontSize), 'transform', turn))
}

/** A text (or a row of it) with its positions shifted. */
const shifted = (node: ModelElement, dx: number, dy: number, root: boolean): ModelElement => {
  let out = node
  for (const [name, by] of [['x', dx], ['y', dy]] as const) {
    const was = out.attrs.find((a) => a.name === name)?.value
    // the text itself has a position whether or not it says so; a row without one follows on from the text before it
    if (was !== undefined || root) out = setAttr(out, name, String(round6(Number(was ?? 0) + by)))
  }
  const children = out.children.map((c: ModelNode) => (c.kind === 'element' ? shifted(c, dx, dy, false) : c))
  return children.every((c, i) => c === out.children[i]) ? out : element(out.name, out.attrs, children)
}

/**
 * The drawing with the element `id` moved by (dx, dy) as `entry` says: `moveEdit`'s attributes, and for a text placed by its
 * coordinates, its rows' too. Null when the entry cannot say.
 */
export const moveElement = (root: ModelElement, id: string, entry: DragEntry, dx: number, dy: number): ModelElement | null => {
  const node = findById(root, id)
  if (!node) return null
  if (node.name !== 'text' || entry.matrix) {
    const set = moveEdit(node, entry, dx, dy)
    return set && setAttrsById(root, id, set)
  }
  const turn = entry.rot ? `rotate(${entry.rot.angle} ${round6(entry.rot.cx + dx)} ${round6(entry.rot.cy + dy)})` : null
  return replaceElement(root, id, setAttr(shifted(node, dx + entry.e, dy + entry.f, true), 'transform', turn))
}

/**
 * How `el`'s placement is written when it moves or scales (read before a preview rewrites it):
 *  - an `Affine` alone: its transform is axis-aligned, and a move bakes it, with the move, into its own coordinates;
 *  - with `rot`: it is turned by `rotate(angle cx cy)` first, which stays a term and turns about the moved centre;
 *  - with `matrix`: any other transform (a skew, a rotation among other terms) or a clipped or masked element: the move goes
 *    in front of that matrix, the geometry untouched (`scratch`: a shape with feature data, baked on a copy at the end).
 * Null when none applies (no id, a value with units, a transform that does not parse). `allowRotated` false keeps to the
 * first kind (a resize of a turned shape is the rotate-aware path's). `<text>` and `<use>` have their own entries, for a
 * move (`moving`) and for a resize, turned or not.
 */
export const planPlacement = (el: Element, allowRotated = true, moving = false): DragEntry | null => {
  if (!el.id) return null
  if (el.localName === 'text' || el.localName === 'use') return moving ? planAnchored(el) : planScale(el)
  // A clipped or masked element is never baked (its silhouette is static in <defs>): the move stays a matrix transform
  if (allowRotated && (el.hasAttribute('clip-path') || el.hasAttribute('mask')) && !hasFeatureData(el)) {
    return matrixEntry(el)
  }
  const turned = allowRotated ? turnedEntry(el) : null
  const entry: DragEntry | null = turned ?? parseAffine(el.getAttribute('transform'))
  // a turned element is judged by its geometry alone (the rotation travels with the move)
  if (!entry || !affineEdit(el, turned ? { ...IDENTITY, e: 0, f: 0 } : entry)) {
    // another transform (a skew, a rotation among other terms): the move is put in front of it as a matrix, geometry untouched
    const general = allowRotated && el.hasAttribute('transform') && affineEdit(el, IDENTITY) ? matrixEntry(el) : null
    const featureData = hasFeatureData(el)
    if (featureData && !el.children.length) {
      // A shape that keeps data of a feature (arrow trim, effects…) is baked on a copy when the drag ends; until then the move is a matrix
      const own6 = parseMatrix(el.getAttribute('transform'))
      return own6 ? { ...IDENTITY, matrix: own6, scratch: true } : null
    }
    if (!general || featureData) return null
    return general
  }
  // Read now, before a preview rewrites the element: every preview bakes the element's own scale into its geometry
  const stroke = strokeForBake(el, entry)
  return Object.keys(stroke).length ? { ...entry, stroke } : entry
}

const round6 = (v: number): number => Number(v.toFixed(6))

/**
 * The attributes that put the element `node` (a DOM or a model element, as it stood when `entry` was planned) moved by
 * (dx, dy) in its parent's coordinates, or null when its kind cannot say (the caller leaves it as it is).
 */
export const moveEdit = (node: Element | ModelElement, entry: DragEntry, dx: number, dy: number): Record<string, string | null> | null => {
  if (entry.matrix) {
    const m = multiply([1, 0, 0, 1, dx, dy], entry.matrix).map(round6)
    // an identity (a clipped shape moved by 0: align, the one already on the line) is no transform at all
    if (!entry.rot && m.every((v, i) => v === [1, 0, 0, 1, 0, 0][i])) return { transform: null }
    const matrix = `matrix(${m.join(' ')})`
    return { transform: entry.rot ? `rotate(${entry.rot.angle} ${round6(entry.rot.cx + dx)} ${round6(entry.rot.cy + dy)}) ${matrix}` : matrix }
  }
  const set = affineEdit(node, compose({ a: 1, d: 1, e: dx, f: dy }, entry))
  if (!set) return null
  // a turned element: the geometry moves by the drag and the rotation turns about the moved centre
  // (a group's move is its transform, not its geometry: it stays after the rotation)
  if (entry.rot) {
    const turn = `rotate(${entry.rot.angle} ${round6(entry.rot.cx + dx)} ${round6(entry.rot.cy + dy)})`
    set.transform = isGroupTag('kind' in node ? node.name : node.localName) && set.transform ? `${turn} ${set.transform}` : turn
  }
  return { ...set, ...entry.stroke }
}

export type { Matrix6 }

/** How the grid snaps (`svgCanvas.snapPointToGrid` / `snapToGrid`). */
export interface GridSnap { point(x: number, y: number): { x: number, y: number }, value(v: number): number }

/** The coordinate pairs a placement writes, snapped together (a non-square grid's nodes are points, not two axes). */
const SNAP_PAIRS: Array<[string, string]> = [['x', 'y'], ['cx', 'cy'], ['x1', 'y1'], ['x2', 'y2'], ['fx', 'fy']]
/** The sizes it writes, snapped on their own. */
const SNAP_SIZES = ['width', 'height', 'r', 'rx', 'ry']

/**
 * A placement's attributes put on the grid: the coordinates it writes land on grid points and its sizes on grid steps, as the
 * DOM bake did (`remapElement`). Only for a shape directly in a layer (inside a group the grid is not the group's), and only
 * plain numbers (a path's `d` and a polyline's `points` move by the snapped drag, as before).
 */
export const snapEdit = (el: Element, set: Record<string, string | null>, grid: GridSnap): Record<string, string | null> => {
  if ((el.parentNode?.parentNode as Element | null)?.localName !== 'svg') return set
  const out = { ...set }
  const num = (v: string | null | undefined): number | null => (v != null && Number.isFinite(Number(v)) ? Number(v) : null)
  for (const [xa, ya] of SNAP_PAIRS) {
    const x = num(out[xa])
    const y = num(out[ya])
    if (x === null || y === null) continue
    const p = grid.point(x, y)
    out[xa] = String(round6(p.x))
    out[ya] = String(round6(p.y))
  }
  for (const n of SNAP_SIZES) {
    const v = num(out[n])
    if (v !== null) out[n] = String(round6(grid.value(v)))
  }
  return out
}

/**
 * The one factor a proportional resize (Shift, or an image's default) scales both axes by, from the factors the pointer gives
 * each axis of a `width` × `height` box. A side grip scales by its own axis. A corner follows the pointer along the box's
 * diagonal: the factor is how far the pointer has gone along it. Taking one axis's factor instead (the width's, or the one
 * that changed most) lets the short side of a thin shape decide: it reaches zero, or crosses it, while the long side has
 * hardly changed, and the shape comes back tiny, or turned over.
 * @param sx - The factor the pointer gives the width (1 when the grip does not move that side)
 * @param sy - The factor the pointer gives the height
 * @param width - The box's width before the resize
 * @param height - The box's height before the resize
 * @param corner - The grip is a corner (moves both sides)
 * @returns The factor for both axes
 */
export const proportionalScale = (sx: number, sy: number, width: number, height: number, corner: boolean): number => {
  if (!corner) return sx === 1 ? sy : sx
  const w2 = width * width
  const h2 = height * height
  if (!(w2 + h2)) return 1
  return (sx * w2 + sy * h2) / (w2 + h2)
}
