/**
 * How deep groups may nest. Everything that walks a drawing (drawing, bounds, hit tests, saving, the layers tree) recurses
 * along its groups, so a drawing with groups nested without limit can overflow the stack, and no guard catches that. Grouping and
 * moving refuse an edit that would nest deeper than `MAX_GROUP_DEPTH`, and `checkDrawing` reports a drawing that is already
 * deeper (`group-too-deep`: an import or a hand-made file, which the editor does not rewrite on load).
 * (VectorCraft's `depth.rs`, MIT OR Apache-2.0: `MAX_DEPTH` and "the engine refuses an edit that would nest deeper".)
 * @module group-depth
 * @license MIT
 */

/** The deepest a group may be: a group directly in a layer is 1 deep, one inside it 2, and so on. */
export const MAX_GROUP_DEPTH = 32

/** A plain group or anchor that is not a layer (the layer's own class, `layer`, is what tells it apart). */
const isNestingGroup = (el: Element): boolean =>
  (el.localName === 'g' || el.localName === 'a') && !/(^|\s)layer(\s|$)/.test(el.getAttribute('class') ?? '')

/** How many groups `el` is inside, itself included when it is one: 0 for a shape directly in a layer. */
export const groupDepth = (el: Element | null): number => {
  let depth = 0
  for (let cur = el; cur && cur.localName !== 'svg'; cur = cur.parentElement) if (isNestingGroup(cur)) depth++
  return depth
}

/** How many groups deep what is inside `el` goes, `el` itself included when it is a group: 0 for a shape. */
export const groupHeight = (el: Element): number => {
  let deepest = 0
  for (const child of Array.from(el.children)) deepest = Math.max(deepest, groupHeight(child))
  return deepest + (isNestingGroup(el) ? 1 : 0)
}

/**
 * Why `members` cannot be put into `container` (a layer or a group) — with `extra` more groups made around them (1 for Group) —
 * or null when they can.
 */
export const nestingIssue = (container: Element | null, members: readonly Element[], extra = 0): string | null => {
  const tallest = members.reduce((most, el) => Math.max(most, groupHeight(el)), 0)
  return groupDepth(container) + extra + tallest > MAX_GROUP_DEPTH
    ? `groups cannot be nested more than ${MAX_GROUP_DEPTH} deep`
    : null
}
