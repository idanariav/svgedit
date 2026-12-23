/**
 * toolCategories.ts — the left tool column's categories and flyout slots, and the step that builds the slots.
 *
 * The idea is VectorCraft's toolbar (`crates/ui-egui/src/toolbar.rs` `BASIC`, MIT OR Apache-2.0): tools sit in a few
 * named categories, each a short run of **slots**; a slot of several tools is one flyout button whose face shows the
 * tool picked from it last, so ~25 tools fit in ~17 buttons and their place says what kind of tool each one is.
 *
 * Which tool is in which slot is declared in `toolCatalog.ts`. The tools are added by their extensions, anywhere in `#tools_left`; `buildToolSlots` runs once they all
 * have (`LeftPanel.finalizeToolOrder`) and moves the members of each slot into a generated `se-flyingbutton`
 * (`id="slot-<first tool>"`, `data-tool-slot`). A slot whose tools are all missing is not built, one with a single
 * tool present stays that plain button, and a tool no slot lists (a third-party extension) keeps its own button in
 * the trailing "Other" category.
 *
 * @module toolCategories
 */

import { TOOL_CATALOG } from './toolCatalog.ts'

/** The catalog's categories as ids: each slot lists its tools, the default face first. */
export const TOOL_CATEGORIES = TOOL_CATALOG.map(({ key, slots }) => ({ key, slots: slots.map((slot) => slot.map((t) => t.id)) }))

/** The category of tools no slot lists. */
export const OTHER_CATEGORY = 'other'

/** The id of the flyout built for a slot of several tools. */
export const slotIdOf = (slot: string[]): string => `slot-${slot[0]}`

/** The category key of a column item: a tool, a built slot, or neither (`OTHER_CATEGORY`). */
export const categoryOf = (id: string): string => {
  for (const cat of TOOL_CATEGORIES) {
    if (cat.slots.some((slot) => slot.includes(id) || slotIdOf(slot) === id)) return cat.key
  }
  return OTHER_CATEGORY
}

/** The column's items in category order (the default order), given the ids present after `buildToolSlots`. */
export const categoryOrder = (ids: string[]): string[] => {
  const listed = TOOL_CATEGORIES.flatMap((cat) => cat.slots.flatMap((slot) => [slotIdOf(slot), ...slot]))
  const known = listed.filter((id, i) => ids.includes(id) && listed.indexOf(id) === i)
  return [...known, ...ids.filter((id) => !listed.includes(id))]
}

/**
 * Move each slot's tools into a flyout of their own (see the module comment). Idempotent: a slot already built is
 * left as it is.
 * @param container `#tools_left`
 * @param title the translated name of a category, for the flyout's tooltip until a tool is picked from it
 */
export const buildToolSlots = (container: HTMLElement, title: (categoryKey: string) => string): void => {
  const find = (id: string): HTMLElement | null => container.querySelector(`[id="${id}"]`)
  for (const cat of TOOL_CATEGORIES) {
    for (const slot of cat.slots) {
      const members = slot.map(find).filter((el): el is HTMLElement => el !== null && el.tagName === 'SE-BUTTON')
      if (members.length < 2 || find(slotIdOf(slot))) continue
      const fly = document.createElement('se-flyingbutton')
      fly.id = slotIdOf(slot)
      fly.setAttribute('data-tool-slot', '')
      fly.setAttribute('title', title(cat.key))
      members[0].before(fly)
      fly.append(...members)
    }
  }
}
