/**
 * toolOrder.ts — persistence for the left panel's user-customized tool order.
 *
 * Stores which tool ids (the direct children of `#tools_left` — plain
 * `se-button`s and `se-flyingbutton` groups alike, the category slots of
 * `toolCategories.ts` among them) sit in the main visible row versus the
 * "Additional tools" overflow bucket, and in what order (`planToolOrder`).
 * Persists through the host `userDataAdapter` when it implements
 * `getToolOrder`/`setToolOrder`, else falls back to `localStorage` under
 * `svg-edit-tool-order` (the same pattern as favorites/hotkey persistence).
 *
 * @module toolOrder
 */
import { getUserDataAdapter } from './userDataAdapter.ts'
import { error as logError } from '@svgedit/svgcanvas/common/logger.ts'
import { OTHER_CATEGORY, TOOL_CATEGORIES, categoryOf, categoryOrder, slotIdOf } from './toolCategories.ts'

/** A saved order: the column's items and the drawer's, in order; `v` is absent in an order saved before categories. */
export interface StoredToolOrder { v?: number, main: string[], overflow: string[] }

const STORAGE_KEY = 'svg-edit-tool-order'

/**
 * Read the persisted `{ main, overflow }` tool order, or `null` when nothing
 * has been customized yet (the caller should fall back to natural DOM order).
 */
export const loadToolOrder = (): StoredToolOrder | null => {
  try {
    const adapter = getUserDataAdapter()
    if (adapter && typeof adapter.getToolOrder === 'function') {
      return (adapter.getToolOrder() as StoredToolOrder | undefined) || null
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY)
      return raw ? JSON.parse(raw) : null
    }
  } catch (err) {
    logError('Failed to load tool order', err, 'toolOrder')
  }
  return null
}

/** Persist the current tool order. */
export const saveToolOrder = ({ main, overflow }: { main: string[], overflow: string[] }): void => {
  try {
    const value = { v: TOOL_ORDER_VERSION, main: [...main], overflow: [...overflow] }
    const adapter = getUserDataAdapter()
    if (adapter && typeof adapter.setToolOrder === 'function') {
      adapter.setToolOrder(value)
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    }
  } catch (err) {
    logError('Failed to persist tool order', err, 'toolOrder')
  }
}

/**
 * Reconcile a stored `{ main, overflow }` order against the tool ids that
 * actually exist right now. Pure/DOM-free so it's directly unit-testable.
 * - Stored ids that no longer exist (removed tool/extension) are dropped.
 * - Ids not seen in the stored order (a new tool/extension) default into
 *   `main`, appended at the end, preserving everyone else's relative order.
 * @param currentIds ids in today's natural/default order
 */
export const reconcileToolOrder = (currentIds: string[], stored: StoredToolOrder | null): { main: string[], overflow: string[] } => {
  const known = new Set(currentIds)
  const storedMain = (stored?.main ?? []).filter((id) => known.has(id))
  const storedOverflow = (stored?.overflow ?? []).filter((id) => known.has(id))
  const placed = new Set([...storedMain, ...storedOverflow])
  const fresh = currentIds.filter((id) => !placed.has(id))
  return { main: [...storedMain, ...fresh], overflow: storedOverflow }
}

/** The version of the saved order: 2 since the column is built of category slots (toolCategories.ts). */
export const TOOL_ORDER_VERSION = 2

/** The column item a tool is in: its slot's flyout when that was built, else the tool itself. */
export const homeOf = (id: string, currentIds: string[]): string => {
  for (const cat of TOOL_CATEGORIES) {
    for (const slot of cat.slots) {
      if (slot.includes(id) && currentIds.includes(slotIdOf(slot))) return slotIdOf(slot)
    }
  }
  return id
}

/**
 * The column's order to apply: a saved order of this version, reconciled; else (nothing saved, or an order saved
 * before the categories, one tool per item) the category order, keeping in the drawer what the user had tucked away
 * there: an item goes to the drawer when its tools were all in the old drawer.
 * @param currentIds the column's items (after `buildToolSlots`), in DOM order
 */
export const planToolOrder = (currentIds: string[], stored: StoredToolOrder | null): { main: string[], overflow: string[] } => {
  const order = categoryOrder(currentIds)
  if (stored?.v === TOOL_ORDER_VERSION) return reconcileToolOrder(order, stored)
  const homes = (ids: string[] | undefined) => new Set((ids ?? []).map((id) => homeOf(id, currentIds)))
  const kept = homes(stored?.main)
  const tucked = homes(stored?.overflow)
  const overflow = order.filter((id) => tucked.has(id) && !kept.has(id))
  return { main: order.filter((id) => !overflow.includes(id)), overflow }
}

/**
 * Put the drawer's tools in the order it shows them: by category heading, keeping the order within one. Keyboard moves
 * and drops work in document order, so it must be the order on screen.
 * @param drawer `#tools_overflow`
 */
export const groupDrawer = (drawer: Element): void => {
  const keys = [...TOOL_CATEGORIES.map((c) => c.key), OTHER_CATEGORY]
  const now = Array.from(drawer.children)
  const grouped = [...now].sort((a, b) => keys.indexOf(categoryOf(a.id)) - keys.indexOf(categoryOf(b.id)))
  if (grouped.some((el, i) => el !== now[i])) drawer.append(...grouped)
}

/**
 * Flag the first item of each category so CSS can draw a divider above it, and name each item's category for the
 * drawer's headings (`slot="cat-<key>"`, see `se-tool-overflow`). Derived from the current order (not stored), so it
 * stays right after any reorder.
 * @param container `#tools_left`
 */
export const markToolGroups = (container: Element): void => {
  let prev: string | null = null
  Array.from(container.children).forEach((el) => {
    if (!el.id || el.id === 'tools_overflow') return
    const cat = categoryOf(el.id)
    el.classList.toggle('tool-group-start', prev !== null && cat !== prev)
    el.setAttribute('slot', `cat-${cat}`)
    prev = cat
  })
  const drawer = container.querySelector(':scope > #tools_overflow')
  if (!drawer) return
  drawer.querySelectorAll(':scope > [id]').forEach((el) => {
    el.classList.remove('tool-group-start')
    el.setAttribute('slot', `cat-${categoryOf(el.id)}`)
  })
  groupDrawer(drawer)
}
