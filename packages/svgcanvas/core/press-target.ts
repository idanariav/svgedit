/**
 * What a select-mode press is on, decided by one ranked list of rules (roadmap R10). The native hit test answers first; each
 * rule then gets the answer so far and may change it, in this order:
 *
 *  1. `prefer-selected`: a press over an element covering a selected one takes the selected one, so a drag moves the
 *     selection; the element pressed is what a click (no drag) selects (`clickSelect`). A press on one member of a
 *     multi-selection keeps the selection for a drag, and a click selects that member. Not with Shift (it adds), not on a grip.
 *  2. `stroke-near`: a fill-less shape (a line, an open path, a hollow shape) within `HIT_PX` of the press wins over the
 *     filled shape or empty canvas under it. Not on a grip. A press right on a selected element keeps it for a drag; the
 *     line is what a click selects.
 *  3. `area-text`: on empty canvas, the empty part of an area text's box is the text.
 *  3b. `rotate-zone`: on empty canvas just outside a corner grip of the selection, the press takes the rotate grip, so a
 *     selection turns from a corner without hunting for the handle on its stalk (`PressTarget.grip`).
 *  4. `selection-box`: on empty canvas inside the selection's box, the selection (a move handle for fill-less shapes and the
 *     gaps beside them). Not with Shift, not for one open path alone (its box is mostly not the shape).
 *  5. `select-behind`: an Alt-click selects the object under the selected one at the press (Inkscape's Alt+click), the
 *     topmost when none of the objects there is selected, and the topmost again after the bottom one: repeated
 *     Alt-clicks walk down the stack to a shape that is covered everywhere. The press keeps the selected one, so an
 *     Alt-drag still duplicates what is selected. Not with Shift, not on a grip; ranked last so the earlier rules cannot
 *     take the click back.
 *
 * None applies to a right-click (the context menu acts on what is selected) or outside select mode. The editing context (a
 * Ctrl/Cmd drill into a group, leaving the entered group) is not a choice of target: `event.ts` settles it first.
 *
 * The rules read the DOM only through `probes`, so they can be tested together (`tests/unit/press-target.test.js`); the
 * rule that made the final choice is in the debug log's `pointer-down` entry (`targetRule`).
 * @module press-target
 * @license MIT
 */

/** What the rules may ask of the DOM. */
export interface PressProbes {
  /** the elements under the press, topmost first (`document.elementsFromPoint`) */
  elementsAt(): Element[]
  /** a fill-less element within reach of the press, or null (`current` is the target so far) */
  strokeNear(current: Element): Element | null
  /** the area text whose box holds the press, as a press target, or null */
  areaTextAt(): Element | null
  /** the selection's union box holds the press */
  inSelectionBox(selected: Element[]): boolean
  /** the selection's rotate grip when the press lies in the zone just outside a corner grip, else null */
  rotateGripAt(): Element | null
  /** `el` is an open line or path (no interior) */
  isOpenPath(el: Element): boolean
  /** the objects a click there could select (resolved through the editing context), topmost first, each once */
  stackAt(): Element[]
}

export interface PressContext {
  mode: string
  /** what the native hit test found (after the editing context is settled) */
  hit: Element
  /** empty canvas */
  root: Element
  /** the selection's grips */
  grips: Element
  /** the selection, without holes */
  selected: Element[]
  shift: boolean
  /** Alt / Option held */
  alt: boolean
  rightClick: boolean
  probes: PressProbes
}

export interface PressTarget {
  target: Element
  /** what the release selects if the press never became a drag (event-select.ts `MoveState.clickSelect`) */
  clickSelect: Element | null
  /** the grip the press takes, when the target is the grips' group and it is not the grip under the pointer (`rotate-zone`) */
  grip?: Element
  /** the rule that made the choice (`hit` when none did) */
  rule: string
}

interface Rule {
  name: string
  apply: (ctx: PressContext, cur: PressTarget) => Partial<PressTarget> | null
}

/** The rules in rank order: a later rule sees, and may change, what the earlier ones chose. */
export const PRESS_RULES: readonly Rule[] = Object.freeze([
  {
    name: 'prefer-selected',
    apply: (ctx, cur) => {
      if (ctx.shift || cur.target === ctx.grips || !ctx.selected.length) return null
      if (!ctx.selected.includes(cur.target)) {
        for (const node of ctx.probes.elementsAt()) {
          const hit = ctx.selected.find((s) => s === node || s.contains(node))
          if (hit) return { target: hit, clickSelect: cur.target !== ctx.root ? cur.target : null }
        }
        return null
      }
      return ctx.selected.length > 1 ? { clickSelect: cur.target } : null
    }
  },
  {
    name: 'stroke-near',
    apply: (ctx, cur) => {
      if (cur.target === ctx.grips) return null
      const near = ctx.probes.strokeNear(cur.target)
      if (!near) return null
      // A press right on a selected element drags that element (a nearby line once took the drag from a freshly drawn
      // stroke-less path, moving an eyebrow instead); a click without a drag still picks the line within reach.
      if (cur.target === ctx.hit && ctx.selected.includes(cur.target)) return { clickSelect: near }
      return { target: near, clickSelect: null }
    }
  },
  {
    name: 'rotate-zone',
    apply: (ctx, cur) => {
      if (cur.target !== ctx.root || !ctx.selected.length || ctx.shift) return null
      const grip = ctx.probes.rotateGripAt()
      return grip ? { target: ctx.grips, grip, clickSelect: null } : null
    }
  },
  {
    name: 'area-text',
    apply: (ctx, cur) => {
      if (cur.target !== ctx.root) return null
      const text = ctx.probes.areaTextAt()
      return text && text !== ctx.root ? { target: text } : null
    }
  },
  {
    name: 'selection-box',
    apply: (ctx, cur) => {
      if (ctx.shift || cur.target !== ctx.root || !ctx.selected.length) return null
      if (ctx.selected.length === 1 && ctx.probes.isOpenPath(ctx.selected[0])) return null
      return ctx.probes.inSelectionBox(ctx.selected) ? { target: ctx.selected[0] } : null
    }
  },
  {
    name: 'select-behind',
    apply: (ctx, cur) => {
      if (!ctx.alt || ctx.shift || cur.target === ctx.grips) return null
      const stack = ctx.probes.stackAt()
      if (stack.length < 2) return null
      const i = stack.findIndex((el) => ctx.selected.includes(el))
      return i < 0
        ? { target: stack[0], clickSelect: stack[0] }
        : { target: stack[i], clickSelect: stack[(i + 1) % stack.length] }
    }
  }
])

/** The target of a press: the native hit, as the rules rank it. */
export const resolvePressTarget = (ctx: PressContext): PressTarget => {
  let cur: PressTarget = { target: ctx.hit, clickSelect: null, rule: 'hit' }
  if (ctx.mode !== 'select' || ctx.rightClick) return cur
  for (const rule of PRESS_RULES) {
    const out = rule.apply(ctx, cur)
    if (out) cur = { ...cur, ...out, rule: rule.name }
  }
  return cur
}
