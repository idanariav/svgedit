/**
 * A text on a path and the path beside it are one object: whatever transform a change puts on the text is applied to the
 * path, which the text follows. A text's `transform` moves the rail it reads with it, so left on the text it would draw the
 * glyphs off the visible path. One rule at the history (`SnapshotHistory` runs it on every step and live preview) instead of
 * one in every gesture: drag, nudge, align, rotate, resize, flip and whatever comes next write the text as they always did.
 * The path's own turn or scale is written into its `d` too: the renderer does not lay a text out again for a change of the
 * path's `transform` alone.
 *
 * A step that takes a rail out of the drawing (delete, a boolean, a cut, join, an offset…), or leaves something that is not
 * a path under its id, turns its texts into plain text where they started, in the same step: a `<textPath>` with nothing to
 * follow draws nothing and cannot be clicked. The same single rule, so no remover has to remember it.
 *
 * Only a rail that is the text's sibling counts (what attaching and the Text tool make): a rail in `<defs>` is not on the
 * canvas, so a text on it moves by its transform as any text does.
 *
 * VectorCraft (https://github.com/storytold/vectorcraft) keeps type on a path as one object (`TextKind::OnPath`); SVG has
 * two elements, so the rule stands in for that.
 * @module text-path-follow
 * @license MIT
 */

import { parseAnchors, anchorsToD, sameAnchorGeometry, flattenSubpaths } from './anchor-path.ts'
import type { Pt, SubPath } from './anchor-path.ts'
import { reversedSubpath } from './path-edit.ts'
import { parseMatrix, multiply, IDENTITY_MATRIX } from './model/matrix.ts'
import type { Matrix6 } from './model/matrix.ts'
import { element, getAttr as attrOf, setAttr, walk } from './model/node.ts'
import type { ModelElement, ModelNode } from './model/node.ts'
import { scaledTextLength } from './placement.ts'

const getAttr = (el: ModelElement, name: string): string | null => attrOf(el, name) ?? null

/** The id a `<textPath>` follows, or null. */
const railId = (href: string | null | undefined): string | null => href?.startsWith('#') ? href.slice(1) : null

/** `els` plus the sibling rail of every text on a path among them: what a copy of them has to take along. */
export const withRails = (els: Element[]): Element[] => {
  const out = new Set(els)
  for (const el of els) {
    const tp = el.localName === 'text' ? el.querySelector('textPath') : null
    const id = railId(tp?.getAttribute('href') ?? tp?.getAttribute('xlink:href'))
    const rail = id && Array.from(el.parentElement?.children ?? []).find((c) => c.id === id && c.localName === 'path')
    if (rail) out.add(rail)
  }
  return [...out]
}

const inverse = ([a, b, c, d, e, f]: Readonly<Matrix6>): Matrix6 | null => {
  const det = a * d - b * c
  if (!(Math.abs(det) > 1e-12)) return null
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

const mapped = (subpaths: SubPath[], m: Readonly<Matrix6>): SubPath[] => {
  const at = ({ x, y }: Pt): Pt => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] })
  return subpaths.map((sp) => ({ closed: sp.closed, anchors: sp.anchors.map((a) => ({ p: at(a.p), hIn: at(a.hIn), hOut: at(a.hOut) })) }))
}

/** Where a path draws in its parent's coordinates, or null when its transform does not parse. */
const drawn = (rail: ModelElement): SubPath[] | null => {
  const own = parseMatrix(getAttr(rail, 'transform'))
  return own && mapped(parseAnchors(getAttr(rail, 'd') ?? ''), own)
}

const elements = (node: ModelElement): ModelElement[] => node.children.filter((c): c is ModelElement => c.kind === 'element')
const textPathOf = (node: ModelElement): ModelElement | undefined => node.name === 'text' ? elements(node).find((c) => c.name === 'textPath') : undefined
const followed = (textPath: ModelElement): string | null => railId(getAttr(textPath, 'href') ?? getAttr(textPath, 'xlink:href'))
const fixed = (node: ModelElement): boolean => getAttr(node, 'clip-path') !== null || getAttr(node, 'mask') !== null

/** A model is immutable and every frame of a preview follows from the same one, so its pairs are found once. */
const known = new WeakMap<ModelElement, ReturnType<typeof findPairs>>()
const pairsOf = (root: ModelElement): ReturnType<typeof findPairs> => {
  const pairs = known.get(root) ?? findPairs(root)
  known.set(root, pairs)
  return pairs
}

/** Each text-on-path's sibling rail, by the text's id: what the drawing was before the change. */
const findPairs = (root: ModelElement): Map<string, { text: ModelElement, rail: ModelElement }> => {
  const out = new Map<string, { text: ModelElement, rail: ModelElement }>()
  const visit = (node: ModelElement): void => {
    const kids = elements(node)
    for (const kid of kids) {
      const tp = textPathOf(kid)
      const rail = tp && kids.find((k) => k.name === 'path' && getAttr(k, 'id') === followed(tp))
      const id = getAttr(kid, 'id')
      if (rail && id) out.set(id, { text: kid, rail })
      visit(kid)
    }
  }
  visit(root)
  return out
}

/** A text (or a row of it) with its lengths scaled by `s`. */
const scaled = (node: ModelElement, s: number): ModelElement => {
  let out = node
  for (const { name, value } of node.attrs) {
    const next = scaledTextLength(name, value, s)
    if (next !== null) out = setAttr(out, name, next)
  }
  return element(out.name, out.attrs, out.children.map((c) => c.kind === 'element' ? scaled(c, s) : c))
}

/** A mirrored rail runs the other way, so the text stays on its side and reads forwards, at the mirrored place. */
const turnedRound = (text: ModelElement): ModelElement => {
  const anchor = getAttr(text, 'text-anchor')
  const out = setAttr(text, 'text-anchor', anchor === 'middle' ? 'middle' : anchor === 'end' ? 'start' : 'end')
  return element(out.name, out.attrs, out.children.map((c) => c.kind === 'element' && c.name === 'textPath'
    ? setAttr(c, 'startOffset', `${100 - (parseFloat(getAttr(c, 'startOffset') ?? '') || 0)}%`)
    : c))
}

/** What a change of `transform` from `before` to `after` did, in the parent's coordinates; null when nothing (or unreadable). */
const change = (before: string | null, after: string | null): Matrix6 | null => {
  if (before === after) return null
  const from = parseMatrix(before)
  const to = parseMatrix(after)
  const back = from && inverse(from)
  if (!back || !to) return null
  const delta = multiply(to, back)
  return delta.every((v, i) => Math.abs(v - IDENTITY_MATRIX[i]) < 1e-9) ? null : delta
}

/**
 * The text and rail after a change, or null to leave both. The text's change of transform goes to the rail (or is dropped when
 * the change took the rail along too, as with both selected: the text must not move a second time), and a changed rail takes
 * its transform into its `d`: the renderer does not lay a text out again when only the rail's `transform` changes.
 */
const follow = (was: { text: ModelElement, rail: ModelElement }, text: ModelElement, rail: ModelElement): { text: ModelElement, rail: ModelElement } | null => {
  if (fixed(text) || fixed(rail)) return null
  const delta = change(getAttr(was.text, 'transform'), getAttr(text, 'transform'))
  const railChanged = getAttr(rail, 'd') !== getAttr(was.rail, 'd') || getAttr(rail, 'transform') !== getAttr(was.rail, 'transform')
  let shape = drawn(rail)
  // a rail with feature data keeps its source geometry, which a feature regenerates `d` from: it takes a transform
  const feature = rail.attrs.some(({ name }) => name.startsWith('se:'))
  if (!shape || (!delta && (!railChanged || feature || getAttr(rail, 'transform') === null))) return null
  let outText = text
  let reverse = false
  if (delta) {
    const old = drawn(was.rail)
    const want = old && mapped(old, delta)
    if (!want) return null
    const mirrored = delta[0] * delta[3] - delta[1] * delta[2] < 0
    // already turned round: another text on this rail has taken it
    let turned = false
    if (!railChanged) shape = want
    else if (!sameAnchorGeometry(want, shape, 0.5)) {
      if (!sameAnchorGeometry(want.map(reversedSubpath), shape, 0.5)) return null
      turned = true
    }
    reverse = mirrored && !turned
    outText = setAttr(outText, 'transform', getAttr(was.text, 'transform'))
    const size = Math.sqrt(Math.abs(delta[0] * delta[3] - delta[1] * delta[2]))
    if (Math.abs(size - 1) > 1e-6) outText = scaled(outText, size)
    if (mirrored) outText = turnedRound(outText)
  }
  if (feature) {
    if (!delta || railChanged) return { text: outText, rail }
    const own = parseMatrix(getAttr(rail, 'transform')) as Matrix6
    return { text: outText, rail: setAttr(rail, 'transform', `matrix(${multiply(delta, own).join(' ')})`) }
  }
  const d = anchorsToD(reverse ? shape.map(reversedSubpath) : shape)
  return { text: outText, rail: setAttr(setAttr(rail, 'd', d), 'transform', null) }
}

/** The point `startOffset` (a percentage or a length) along `shape`, its start when unset and its end when past it. */
const pointAlong = (shape: SubPath[], startOffset: string | null): Pt => {
  const lines = flattenSubpaths(shape).map(({ pts }) => pts)
  const segments = lines.flatMap((pts) => pts.slice(1).map((b, i) => [pts[i], b, Math.hypot(b.x - pts[i].x, b.y - pts[i].y)] as const))
  const total = segments.reduce((sum, [, , length]) => sum + length, 0)
  const offset = parseFloat(startOffset ?? '') || 0
  let left = Math.max(0, startOffset?.trim().endsWith('%') ? total * offset / 100 : offset)
  for (const [a, b, length] of segments) {
    if (left <= length && length > 0) return { x: a.x + (b.x - a.x) * left / length, y: a.y + (b.y - a.y) * left / length }
    left -= length
  }
  return segments[segments.length - 1]?.[1] ?? lines[0]?.[0] ?? { x: 0, y: 0 }
}

/** The paths of a drawing by id: what a `<textPath>` can follow. */
const pathsById = (root: ModelElement): Map<string, ModelElement> => {
  const out = new Map<string, ModelElement>()
  walk(root, (node) => {
    const id = node.kind === 'element' && node.name === 'path' ? getAttr(node, 'id') : null
    if (id) out.set(id, node as ModelElement)
  })
  return out
}

/** A text on a rail that left the drawing, as plain text starting where it started on the rail. */
const plain = (text: ModelElement, textPath: ModelElement, rail: ModelElement): ModelElement => {
  const shape = drawn(rail)
  const at = shape ? pointAlong(shape, getAttr(textPath, 'startOffset')) : { x: 0, y: 0 }
  const placed = setAttr(setAttr(text, 'x', String(+at.x.toFixed(3))), 'y', String(+at.y.toFixed(3)))
  return element(placed.name, placed.attrs, placed.children.flatMap((c) => c === textPath ? textPath.children : [c]))
}

const railsKnown = new WeakMap<ModelElement, Map<string, ModelElement>>()
/** The paths some text of this drawing follows, by id. Found once per model, so a step without text on a path costs nothing. */
const railsRead = (root: ModelElement): Map<string, ModelElement> => {
  let rails = railsKnown.get(root)
  if (rails) return rails
  const ids: string[] = []
  walk(root, (node) => {
    const tp = node.kind === 'element' && textPathOf(node)
    const id = tp && followed(tp)
    if (id) ids.push(id)
  })
  const paths = ids.length ? pathsById(root) : new Map<string, ModelElement>()
  rails = new Map(ids.flatMap((id) => paths.has(id) ? [[id, paths.get(id) as ModelElement]] : []))
  railsKnown.set(root, rails)
  return rails
}

/** `next` with every text whose rail this change took away made plain text; `next` itself when there is none. */
const releaseLost = (prev: ModelElement, next: ModelElement): ModelElement => {
  const before = railsRead(prev)
  if (!before.size) return next
  const after = pathsById(next)
  if ([...before.keys()].every((id) => after.has(id))) return next
  const visit = (node: ModelElement): ModelElement => {
    const tp = textPathOf(node)
    const id = tp && followed(tp)
    if (tp && id) {
      const rail = before.get(id)
      return rail && !after.has(id) ? plain(node, tp, rail) : node
    }
    const kids: ModelNode[] = node.children.map((c) => c.kind === 'element' ? visit(c) : c)
    return kids.every((c, i) => c === node.children[i]) ? node : element(node.name, node.attrs, kids)
  }
  return visit(next)
}

/** `next` with every text-on-path's change of transform since `prev` given to its rail; `next` itself when there is none. */
const giveTransforms = (prev: ModelElement, next: ModelElement): ModelElement => {
  const before = pairsOf(prev)
  if (!before.size) return next
  const visit = (node: ModelElement): ModelElement => {
    const kids: ModelNode[] = node.children.map((c) => c.kind === 'element' ? visit(c) : c)
    for (let i = 0; i < kids.length; i++) {
      const text = kids[i]
      if (text.kind !== 'element') continue
      const tp = textPathOf(text)
      const was = tp && before.get(getAttr(text, 'id') ?? '')
      if (!was || followed(tp) !== getAttr(was.rail, 'id')) continue
      const j = kids.findIndex((k) => k.kind === 'element' && k.name === 'path' && getAttr(k, 'id') === followed(tp))
      if (j < 0) continue
      const out = follow(was, text, kids[j] as ModelElement)
      if (out) { kids[i] = out.text; kids[j] = out.rail }
    }
    return kids.every((c, i) => c === node.children[i]) ? node : element(node.name, node.attrs, kids)
  }
  return visit(next)
}

/** What a step from `prev` to `next` does to text on a path beyond what its writer did; `next` itself when nothing. */
export const followRails = (prev: ModelElement, next: ModelElement): ModelElement =>
  prev === next ? next : releaseLost(prev, giveTransforms(prev, next))
