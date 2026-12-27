/**
 * The opacity a selected object is drawn with, and the writes that give it another: a group whose members share an
 * opacity of their own (drawn faded, then grouped) is read and set on the members, not on the group that shows 100 %.
 */
import { isExpandableGroup, isPanelObject } from './object-state.ts'

const ownOpacity = (el: Element): number => Number(el.getAttribute('opacity') || 1)

const membersOf = (el: Element): Element[] => isExpandableGroup(el) ? Array.from(el.children).filter(isPanelObject) : []

/** The one opacity everything inside `el` is drawn with, its own included; null when the parts differ. */
const carried = (el: Element): number | null => {
  const members = membersOf(el)
  if (!members.length) return ownOpacity(el)
  const [first, ...rest] = members.map(carried)
  if (first === undefined || first === null || rest.some((o) => o !== first)) return null
  return first * ownOpacity(el)
}

/** Do the members of `el` carry one opacity below 1 themselves? Then that is where an edit belongs. */
const membersCarry = (members: Element[]): boolean => {
  const [first, ...rest] = members.map(carried)
  return first !== undefined && first !== null && first !== 1 && rest.every((o) => o === first)
}

/** What the Opacity field shows for one object (0..1). A group whose members differ shows its own. */
export const drawnOpacity = (el: Element): number => carried(el) ?? ownOpacity(el)

/** The `opacity` attributes to write (null removes) so `el` is drawn at `value`. */
export const opacityEdits = (el: Element, value: number): Array<{ el: Element, value: string | null }> => {
  const members = membersOf(el)
  if (!membersCarry(members)) return [{ el, value: String(value) }]
  return [
    ...(el.hasAttribute('opacity') ? [{ el, value: null }] : []),
    ...members.flatMap((member) => opacityEdits(member, value))
  ]
}
