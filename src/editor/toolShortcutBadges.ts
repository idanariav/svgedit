/**
 * Tool shortcut badges: the key that activates a tool, drawn at the bottom right of its icon in the left
 * panel and on the top panel's buttons (a `data-shortcut` attribute that `svgedit.css` paints with `::after`, so the icon artwork stays the same
 * whatever the binding is). A tool without a key gets nothing. The text follows the hotkey manager's *effective*
 * keys, so a rebinding in the Hotkey Manager shows at once.
 *
 * A flyout (the Shapes button) has no key of its own by default; its face activates the tool last picked from
 * it, so it shows that tool's key until it is bound itself.
 * @module toolShortcutBadges
 */
import { formatBadgeKey, shownKey } from './Hotkeys.ts'

const TOOL_SELECTOR = 'se-button[id], se-flyingbutton[id], se-shape-library[id]'

/**
 * @param el a tool button
 * @returns the badge text, '' for none
 */
export const badgeFor = (hotkeys: import('./Hotkeys.ts').default, el: Element): string => {
  const own = shownKey(hotkeys, el.id)
  if (own) return formatBadgeKey(own)
  const slot = (el as unknown as { activeSlot?: Element }).activeSlot
  return slot?.id ? formatBadgeKey(shownKey(hotkeys, slot.id) ?? null) : ''
}

/**
 * Keep the badges of `panel`'s tools in step with the hotkeys.
 * @param panel a tool panel: the left tool column, or the top panel
 */
export const initToolShortcutBadges = (panel: Element, hotkeys: import('./Hotkeys.ts').default): { refresh: () => void, destroy: () => void } => {
  const refresh = () => {
    for (const el of panel.querySelectorAll(TOOL_SELECTOR)) {
      const text = badgeFor(hotkeys, el)
      if (text) el.setAttribute('data-shortcut', text)
      else el.removeAttribute('data-shortcut')
    }
  }
  let queued = false
  // Tools arrive late (extensions) and a flyout's face changes when another tool is picked: look again once
  // the burst of changes is over.
  const later = () => {
    if (queued) return
    queued = true
    queueMicrotask(() => { queued = false; refresh() })
  }
  const unsubscribe = hotkeys.onChange(later)
  const observer = new MutationObserver((records) => {
    if (records.length) later()
  })
  observer.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['id', 'pressed'] })
  panel.addEventListener('click', later)
  refresh()
  return {
    refresh,
    destroy () {
      unsubscribe()
      observer.disconnect()
      panel.removeEventListener('click', later)
    }
  }
}
