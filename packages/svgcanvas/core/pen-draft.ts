/**
 * The Pen's drawing as pure data: a draft subpath (`{ closed, anchors }`, the model of `anchor-path.ts`) and the presses that
 * shape it. No DOM, no canvas: `pen-tool.ts` feeds it pointer positions and draws what it returns, so every behaviour of the
 * Pen is a function a unit test can call.
 *
 * A press places or picks something and the drag after it shapes handles; the press object (`PenPress`) carries what the
 * drag needs to remember (where the anchor went, the handle Alt froze, the first anchor as it was before a close).
 *
 * - click adds a corner anchor; press-drag adds a smooth one with symmetric handles (`pressPlace` + `dragPress`);
 *   Alt freezes the incoming handle where it was, so only the outgoing one follows; Space held moves the anchor with its
 *   handles; Shift constrains the handle's angle.
 * - a press on the first anchor closes the path; the drag shapes the closing curve (`pressClose`): the first anchor's
 *   incoming handle mirrors the pointer, its outgoing handle stays on a corner and turns to stay in line on a smooth anchor.
 * - a press on the last anchor retracts its outgoing handle, and a drag from it pulls a new one (`pressRetract`).
 * - Alt on a handle end moves that handle alone, on an anchor pulls symmetric handles out of it, and a click turns a smooth
 *   anchor into a corner (`pickConvert`, `pressConvert`): the Anchor Point tool's gestures, lent to the Pen.
 *
 * - Alt on a segment reshapes it: the segment bends so the spot under the pointer follows the drag, its anchors staying put
 *   (`pickReshape`, `bendSegment`).
 * - `pulledHandle` says which handle a drag is pulling, for the length / angle readout.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/pen.rs`, MIT OR Apache-2.0.
 *
 * @module pen-draft
 * @license MIT
 */

import { anchorsToD, hasIn, hasOut, isLineSegment } from './anchor-path.ts'
import { nearestOnPath } from './path-cut.ts'
import { snapToAngle } from './math.ts'
import type { Anchor, Pt, SubPath } from './anchor-path.ts'

/** The modifiers a drag reads. */
export interface PenMods { shift: boolean, alt: boolean, space: boolean }

/** What a press picked, and what its drag has to remember. */
export type PenPress =
  /** a new anchor (the last of the draft); `inH` is the incoming handle as last shown (Alt freezes it) */
  | { kind: 'place', at: Pt, inH: Pt }
  /** the first anchor, closing the path; `first` is it as it was before the press, `out` its outgoing handle as the drag last left it */
  | { kind: 'close', first: Anchor, out: Pt }
  /** the last anchor: its outgoing handle was retracted and a drag pulls a new one out of it */
  | { kind: 'retract', index: number }
  /** one handle end, moved alone (Alt) */
  | { kind: 'handle', index: number, which: 'in' | 'out' }
  /** an anchor (Alt): a drag pulls symmetric handles out of it, a click makes it a corner */
  | { kind: 'pull', index: number, at: Pt }
  /** a segment (Alt): the drag bends it; `base` is the subpath as it was when the press began, `from` where it began */
  | { kind: 'bend', seg: number, t: number, from: Pt, base: SubPath }

const copy = (p: Pt): Pt => ({ x: p.x, y: p.y })
const cloneAnchor = (a: Anchor): Anchor => ({ p: copy(a.p), hIn: copy(a.hIn), hOut: copy(a.hOut) })
const cloneDraft = (d: SubPath): SubPath => ({ closed: d.closed, anchors: d.anchors.map(cloneAnchor) })
const cornerAt = (p: Pt): Anchor => ({ p: copy(p), hIn: copy(p), hOut: copy(p) })
const mirror = (about: Pt, p: Pt): Pt => ({ x: about.x - (p.x - about.x), y: about.y - (p.y - about.y) })
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)

/** `to` pulled to the nearest 15° from `from` (the angle step every Shift in the editor uses). */
export const constrain = (from: Pt, to: Pt): Pt => {
  const { x, y } = snapToAngle(from.x, from.y, to.x, to.y)
  return { x, y }
}

/** A draft of one anchor, with no handles. */
export const newDraft = (p: Pt): SubPath => ({ closed: false, anchors: [cornerAt(p)] })

/** A draft carried on from an existing open subpath (its last anchor is where drawing goes on). */
export const draftFrom = (sp: SubPath): SubPath => cloneDraft(sp)

/** Path data of the draft (an open draft of one anchor is a lone `M`). */
export const draftD = (d: SubPath): string => anchorsToD([d])

/** Whether a closed-looking draft has any curve in it at all (two anchors with none closed along themselves: A B A). */
const straight = (d: SubPath): boolean => d.anchors.every((a) => !hasIn(a) && !hasOut(a))

/** An anchor whose handles are both out and in line through it, on opposite sides: dragging one turns the other. */
export const isSmooth = (a: Anchor): boolean => {
  if (!hasIn(a) || !hasOut(a)) return false
  const ix = a.hIn.x - a.p.x
  const iy = a.hIn.y - a.p.y
  const ox = a.hOut.x - a.p.x
  const oy = a.hOut.y - a.p.y
  const cross = ix * oy - iy * ox
  const dot = ix * ox + iy * oy
  return dot < 0 && Math.abs(cross) <= 1e-6 * Math.hypot(ix, iy) * Math.hypot(ox, oy)
}

// ---- presses ------------------------------------------------------------------------------------------------------

/** The first press of a path: a draft of one anchor, whose drag shapes its handles like any other. */
export const pressStart = (p: Pt): { draft: SubPath, press: PenPress } => ({
  draft: newDraft(p),
  press: { kind: 'place', at: copy(p), inH: copy(p) }
})

/** A press that adds a corner anchor at `p` after the last one. */
export const pressPlace = (draft: SubPath, p: Pt): { draft: SubPath, press: PenPress } => {
  const next = cloneDraft(draft)
  next.anchors.push(cornerAt(p))
  return { draft: next, press: { kind: 'place', at: copy(p), inH: copy(p) } }
}

/**
 * A press on the first anchor: the path closes, the anchor a corner (its incoming handle retracted) until a drag pulls
 * one out. `null` for a draft that cannot close (one anchor: it would be its own end).
 */
export const pressClose = (draft: SubPath): { draft: SubPath, press: PenPress } | null => {
  if (draft.anchors.length < 2) return null
  const next = cloneDraft(draft)
  const first = next.anchors[0]
  const press: PenPress = { kind: 'close', first: cloneAnchor(first), out: copy(first.hOut) }
  next.closed = true
  first.hIn = copy(first.p)
  return { draft: next, press }
}

/** A press on the last anchor: its outgoing handle goes, so the next segment leaves it as a corner. */
export const pressRetract = (draft: SubPath): { draft: SubPath, press: PenPress } => {
  const next = cloneDraft(draft)
  const index = next.anchors.length - 1
  next.anchors[index].hOut = copy(next.anchors[index].p)
  return { draft: next, press: { kind: 'retract', index } }
}

/**
 * What Alt would grab at `pt`: a handle end (they win: they sit over their anchor's own segment) or an anchor, within `tol`.
 */
export const pickConvert = (draft: SubPath, pt: Pt, tol: number): PenPress | null => {
  let best: { press: PenPress, d: number } | null = null
  draft.anchors.forEach((a, index) => {
    if (hasIn(a) && dist(a.hIn, pt) <= tol && (!best || dist(a.hIn, pt) < best.d)) best = { press: { kind: 'handle', index, which: 'in' }, d: dist(a.hIn, pt) }
    if (hasOut(a) && dist(a.hOut, pt) <= tol && (!best || dist(a.hOut, pt) < best.d)) best = { press: { kind: 'handle', index, which: 'out' }, d: dist(a.hOut, pt) }
  })
  if (best) return (best as { press: PenPress }).press
  let nearest: { index: number, d: number } | null = null
  draft.anchors.forEach((a, index) => {
    const d = dist(a.p, pt)
    if (d <= tol && (!nearest || d < nearest.d)) nearest = { index, d }
  })
  return nearest ? { kind: 'pull', index: (nearest as { index: number }).index, at: copy(draft.anchors[(nearest as { index: number }).index].p) } : null
}

/**
 * Bend segment `seg` of `sp` so the point at parameter `t` moves by `delta`, its two anchors staying where they are: only the
 * handles of the segment move, in proportion to how much each one pulls the spot at `t` (a straight segment first becomes a
 * curve). An anchor that was smooth stays smooth (its other handle turns to stay in line, at its own length).
 * @returns a new subpath; the input is untouched
 */
export const bendSegment = (sp: SubPath, seg: number, t: number, delta: Pt): SubPath => {
  const next = cloneDraft(sp)
  const n = next.anchors.length
  const a0 = next.anchors[seg % n]
  const a1 = next.anchors[(seg + 1) % n]
  const smooth0 = isSmooth(a0)
  const smooth1 = isSmooth(a1)
  if (isLineSegment(a0, a1)) {
    a0.hOut = { x: a0.p.x + (a1.p.x - a0.p.x) / 3, y: a0.p.y + (a1.p.y - a0.p.y) / 3 }
    a1.hIn = { x: a1.p.x - (a1.p.x - a0.p.x) / 3, y: a1.p.y - (a1.p.y - a0.p.y) / 3 }
  }
  const u = Math.min(0.95, Math.max(0.05, t))
  // B(u) moves by 3(1-u)²u·δ1 + 3(1-u)u²·δ2; weights (1-u) and u make that exactly `delta`
  const k = 1 / (3 * (1 - u) * u * ((1 - u) ** 2 + u ** 2))
  a0.hOut = { x: a0.hOut.x + delta.x * (1 - u) * k, y: a0.hOut.y + delta.y * (1 - u) * k }
  a1.hIn = { x: a1.hIn.x + delta.x * u * k, y: a1.hIn.y + delta.y * u * k }
  const keepLine = (a: Anchor, moved: 'in' | 'out'): void => {
    const m = moved === 'out' ? a.hOut : a.hIn
    const other = moved === 'out' ? a.hIn : a.hOut
    const len = dist(other, a.p)
    const away = dist(m, a.p) || 1
    const turned = { x: a.p.x - ((m.x - a.p.x) / away) * len, y: a.p.y - ((m.y - a.p.y) / away) * len }
    if (moved === 'out') a.hIn = turned
    else a.hOut = turned
  }
  if (smooth0) keepLine(a0, 'out')
  if (smooth1) keepLine(a1, 'in')
  return next
}

/** What Alt would reshape at `pt`: the segment of `sp` nearest to it, within `tol`. */
export const pickReshape = (sp: SubPath, pt: Pt, tol: number): PenPress | null => {
  const spot = nearestOnPath([sp], pt, tol)
  return spot ? { kind: 'bend', seg: spot.seg, t: spot.t, from: copy(pt), base: cloneDraft(sp) } : null
}

/**
 * The handle a drag is pulling out of its anchor, as `[anchor, handle end]`: the outgoing handle of a new, retracted or pulled
 * anchor, the incoming one of the first anchor closing the path, the one handle an Alt drag moves. Null for the rest.
 */
export const pulledHandle = (draft: SubPath, press: PenPress): [Pt, Pt] | null => {
  switch (press.kind) {
    case 'place': { const a = draft.anchors[draft.anchors.length - 1]; return [a.p, a.hOut] }
    case 'close': return [draft.anchors[0].p, draft.anchors[0].hIn]
    case 'retract':
    case 'pull': { const a = draft.anchors[press.index]; return [a.p, a.hOut] }
    case 'handle': { const a = draft.anchors[press.index]; return [a.p, press.which === 'in' ? a.hIn : a.hOut] }
    default: return null
  }
}

// ---- drags --------------------------------------------------------------------------------------------------------

/**
 * The press's drag moved to `pointer` (`last` is where the pointer was at the previous event, which Space needs: it moves the
 * anchor by as much as the pointer moved).
 * @returns the shaped draft and the press as the drag leaves it
 */
export const dragPress = (draft: SubPath, press: PenPress, pointer: Pt, last: Pt, mods: PenMods): { draft: SubPath, press: PenPress } => {
  const next = cloneDraft(draft)
  const dx = pointer.x - last.x
  const dy = pointer.y - last.y
  switch (press.kind) {
    case 'place': {
      let at = press.at
      let inH = press.inH
      if (mods.space) {
        at = { x: at.x + dx, y: at.y + dy }
        inH = { x: inH.x + dx, y: inH.y + dy }
      }
      const out = mods.shift ? constrain(at, pointer) : copy(pointer)
      // Alt keeps the curve already shaped into the anchor: only the outgoing handle follows
      const hIn = mods.alt ? inH : mirror(at, out)
      next.anchors[next.anchors.length - 1] = { p: copy(at), hIn: copy(hIn), hOut: out }
      return { draft: next, press: { kind: 'place', at, inH: hIn } }
    }
    case 'close': {
      const first = cloneAnchor(press.first)
      let out = copy(press.out)
      if (mods.space) {
        for (const k of ['p', 'hIn', 'hOut'] as const) first[k] = { x: first[k].x + dx, y: first[k].y + dy }
        out = { x: out.x + dx, y: out.y + dy }
      }
      const a = first.p
      const ptr = mods.shift ? constrain(a, pointer) : copy(pointer)
      const hIn = mirror(a, ptr)
      let hOut = out
      if (!mods.alt && isSmooth(press.first)) {
        // a smooth first anchor turns its outgoing handle to stay in line, at its own length
        const len = dist(first.hOut, a)
        const away = dist(a, hIn) || 1
        hOut = { x: a.x - ((hIn.x - a.x) / away) * len, y: a.y - ((hIn.y - a.y) / away) * len }
      }
      next.anchors[0] = { p: copy(a), hIn, hOut: copy(hOut) }
      return { draft: next, press: { kind: 'close', first, out: mods.alt ? out : hOut } }
    }
    case 'retract': {
      const a = next.anchors[press.index]
      a.hOut = mods.shift ? constrain(a.p, pointer) : copy(pointer)
      return { draft: next, press }
    }
    case 'handle': {
      const a = next.anchors[press.index]
      const to = mods.shift ? constrain(a.p, pointer) : copy(pointer)
      if (press.which === 'in') a.hIn = to
      else a.hOut = to
      return { draft: next, press }
    }
    case 'pull': {
      const a = next.anchors[press.index]
      const out = mods.shift ? constrain(a.p, pointer) : copy(pointer)
      a.hOut = out
      a.hIn = mirror(a.p, out)
      return { draft: next, press }
    }
    case 'bend':
      // always from the subpath as the press found it: the drag is "this much from where it began"
      return { draft: bendSegment(press.base, press.seg, press.t, { x: pointer.x - press.from.x, y: pointer.y - press.from.y }), press }
  }
}

/**
 * The press ended without its drag passing the threshold: what a plain click does. Alt-click on a smooth anchor makes it a
 * corner; a click on the first anchor of a two-anchor draft that nothing curves (it would run out and back over itself)
 * leaves the path open.
 */
export const releaseClick = (draft: SubPath, press: PenPress): SubPath => {
  const next = cloneDraft(draft)
  if (press.kind === 'pull') {
    const a = next.anchors[press.index]
    a.hIn = copy(a.p)
    a.hOut = copy(a.p)
  }
  return closeIfWorthIt(next, press)
}

/** The press ended after a drag. */
export const releaseDrag = (draft: SubPath, press: PenPress): SubPath => closeIfWorthIt(cloneDraft(draft), press)

const closeIfWorthIt = (draft: SubPath, press: PenPress): SubPath => {
  // A 2-point path closes only along a curved closing edge: a straight one makes a shape that runs out and back over itself.
  if (press.kind === 'close' && draft.anchors.length === 2 && straight(draft)) return { ...draft, closed: false }
  return draft
}

// ---- feedback -----------------------------------------------------------------------------------------------------

/** The segment a click at `to` would add after the last anchor, as path data (a curve when the last anchor has an outgoing handle). */
export const rubberBandD = (draft: SubPath, to: Pt): string => {
  const last = draft.anchors[draft.anchors.length - 1]
  const f = (p: Pt): string => `${p.x},${p.y}`
  return hasOut(last) ? `M${f(last.p)} C${f(last.hOut)} ${f(to)} ${f(to)}` : `M${f(last.p)} L${f(to)}`
}

/** The segments the draft has so far, with the handles a viewer would draw: `[anchor, handle]` pairs of every live handle. */
export const handleLines = (draft: SubPath): Array<[Pt, Pt]> => {
  const out: Array<[Pt, Pt]> = []
  for (const a of draft.anchors) {
    if (hasIn(a)) out.push([a.p, a.hIn])
    if (hasOut(a)) out.push([a.p, a.hOut])
  }
  return out
}
