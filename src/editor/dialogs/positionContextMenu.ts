// positionContextMenu.ts — Where a right-click menu opens and what closes it.

/**
 * Position a `position: fixed` context menu at the given viewport coordinates,
 * keeping it inside the viewport.
 * `position: fixed` is only resolved against the viewport when no ancestor
 * establishes a containing block. When svgedit is embedded somewhere that a
 * transformed/filtered/contained ancestor exists (e.g. the Obsidian plugin,
 * where the workspace leaf is positioned with a CSS transform), that ancestor
 * becomes the containing block, so `clientX`/`clientY` are no longer the
 * coordinates the menu is laid out in. We render the menu, measure the offset
 * between where it actually landed and where we asked, and correct for it —
 * which is a no-op in the plain-viewport case.
 * @param dialog - the menu element (position: fixed)
 * @param clientX - cursor viewport x
 * @param clientY - cursor viewport y
 * @param offsetX - horizontal shift applied to the cursor anchor
 */
export const positionContextMenu = (dialog: HTMLElement, clientX: number, clientY: number, offsetX: number = 0): void => {
  // Render at the origin of the containing block so we can measure both the
  // menu's size and the containing block's offset from the viewport.
  dialog.style.left = '0px'
  dialog.style.top = '0px'
  dialog.style.display = 'block'
  const rect = dialog.getBoundingClientRect()
  const blockLeft = rect.left // viewport x when style.left === 0
  const blockTop = rect.top
  const vw = window.innerWidth
  const vh = window.innerHeight
  // Desired viewport position, clamped so the menu stays fully on screen.
  const vx = Math.max(0, Math.min(clientX + offsetX, vw - rect.width))
  const vy = Math.max(0, Math.min(clientY, vh - rect.height))
  // Convert the viewport target back into the containing block's coordinates.
  dialog.style.left = (vx - blockLeft) + 'px'
  dialog.style.top = (vy - blockTop) + 'px'
}

/**
 * Close an open context menu the way it is expected to go: a press anywhere else (a panel, the toolbar, the canvas, where
 * a right-click then opens it anew), Escape, or a key meant for the drawing, which would leave its rows and values stale.
 * (VectorCraft's canvas menu is closed by the same, crates/ui-egui/src/canvas/context_menu.rs.)
 * @param host the element that holds the menu
 * @param menu the menu itself; it is open while displayed
 * @param signal removes the listeners
 */
export const dismissContextMenu = (host: Element, menu: HTMLElement, signal: AbortSignal): void => {
  // the colour dialog a swatch in the menu opened is part of it
  const inside = (e: Event) => e.composedPath().some((n) => n === host || (n as Element).localName === 'se-color-dialog')
  const close = () => { menu.style.display = 'none' }
  document.addEventListener('mousedown', (e) => { if (!inside(e)) close() }, { capture: true, signal })
  // capture, so Escape closes the menu before it leaves a group or a tool
  document.addEventListener('keydown', (e) => {
    if (menu.style.display !== 'block') return
    if (e.key === 'Escape') {
      close()
      e.stopPropagation()
    } else if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key) && !inside(e)) {
      close()
    }
  }, { capture: true, signal })
}
