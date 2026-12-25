// popoverPlacement.ts — Places a toolbar popover (a flyout, the Additional tools drawer, the options bar's "⋯") beside or under its button, inside the editor's own box, and closes it on a press elsewhere.

const MARGIN = 8

/**
 * Put a `position: fixed` menu level with its anchor, moved up when it would run past the bottom.
 * The limits are the window narrowed to the editor's box: a host pane (Obsidian's) is often shorter than the window.
 * A transformed or contained host ancestor makes `fixed` relative to itself rather than the window, so its offset is
 * measured and taken back out.
 * @param menu the popover, already displayed
 * @param anchor the button it opens from
 * @param bounds the editor's box (the `.svg_editor` root), or null for the window
 * @param capHeight cap the menu to the available height (it must scroll then)
 */
export const placeBeside = (menu: HTMLElement, anchor: Element, bounds: Element | null, capHeight = false): void => {
  const vh = window.innerHeight
  const box = bounds?.getBoundingClientRect()
  const minTop = Math.max(0, box?.top ?? 0) + MARGIN
  const maxBottom = Math.min(vh, box?.bottom ?? vh) - MARGIN
  if (capHeight) menu.style.maxHeight = `${Math.max(0, maxBottom - minTop)}px`
  menu.style.top = '0px'
  const { top: offset, height } = menu.getBoundingClientRect()
  const at = anchor.getBoundingClientRect().top
  const top = at + height > maxBottom ? Math.max(minTop, maxBottom - height) : at
  menu.style.top = `${top - offset}px`
}

/**
 * Put a `position: fixed` popover under its anchor, its right edge level with the anchor's (moved left or right to stay
 * inside `bounds`). The same measured offset as `placeBeside` takes out a transformed host ancestor.
 * @param menu the popover, already displayed
 * @param anchor the button it opens from
 * @param bounds the editor's box (the `.svg_editor` root), or null for the window
 */
export const placeBelow = (menu: HTMLElement, anchor: Element, bounds: Element | null): void => {
  const box = bounds?.getBoundingClientRect()
  const minLeft = Math.max(4, box ? box.left + 4 : 4)
  const maxRight = Math.min(window.innerWidth - 4, box ? box.right - 4 : window.innerWidth - 4)
  menu.style.left = '0px'
  menu.style.top = '0px'
  const { left: offsetX, top: offsetY, width } = menu.getBoundingClientRect()
  const a = anchor.getBoundingClientRect()
  const left = Math.max(minLeft, Math.min(a.right - width, maxRight - width))
  menu.style.left = `${left - offsetX}px`
  menu.style.top = `${a.bottom + 6 - offsetY}px`
}

/**
 * Close a popover on a click or right-click outside its component. Decided from the event's path, on the way down: a
 * component that stops the event (another flyout, the drawer) is still "outside".
 * @param host the component that holds the popover
 * @param close called for every press outside; a closed popover ignores it
 * @param signal removes the listeners
 */
export const dismissOnOutsidePress = (host: Element, close: () => void, signal: AbortSignal): void => {
  const onPress = (e: Event) => { if (!e.composedPath().includes(host)) close() }
  document.addEventListener('click', onPress, { capture: true, signal })
  document.addEventListener('contextmenu', onPress, { capture: true, signal })
}

/**
 * The keydown handler of an open popover's Escape, for `document` in the capture phase: it closes the popover and takes
 * the key, so the same press does not also leave the entered group, a mask or the tool. A popover that is not on screen
 * (its panel was hidden under it) is closed without taking the key.
 * @param host the component that holds the popover
 * @param close closes it
 */
export const escapeCloses = (host: Element, close: () => void) => (e: KeyboardEvent): void => {
  if (e.key !== 'Escape') return
  if (host.checkVisibility?.() ?? true) {
    e.preventDefault()
    e.stopPropagation()
  }
  close()
}
