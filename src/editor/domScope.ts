/**
 * Resolve the editor container that owns a given element.
 * svgedit's chrome uses fixed element IDs (workarea, fill_color, the se-*
 * dialogs, …), so a global `getElementById`/`querySelector` returns the first
 * match when several editors share one document. The editor tags its container
 * with `data-svgedit-root` (see EditorStartup constructor); web components and
 * dialogs — which hold no editor reference — call this to walk up to their own
 * container and keep light-DOM lookups within the owning editor.
 * Falls back to the whole document for standalone (single-editor) use.
 * @param el A component/dialog element somewhere inside an editor.
 */
export const closestRoot = (el: Element | null): Element | Document => el?.closest?.('[data-svgedit-root]') ?? document

/**
 * Track which editor instance is "active" (last interacted with), so
 * document-level keyboard shortcut / paste handlers — which every mounted
 * editor registers — only fire for the focused editor. Until any editor is
 * interacted with, no editor is active and all are allowed (single-editor case).
 *
 * This is a fallback signal only — see `isActiveEditor()` below, which prefers
 * live DOM focus when it's available and only consults this cached pointer
 * when nothing is currently focused inside any editor.
 */
let activeEditor: EditorInstance | null = null

/** Mark an editor instance as the active one. */
export const setActiveEditor = (editor: EditorInstance): void => { activeEditor = editor }

/**
 * Clear the active editor, but only if `editor` is the one currently active.
 * Use this on destroy instead of `setActiveEditor(null)`: with 3+ editors
 * mounted, unconditionally nulling out the active editor on destroy would
 * make every remaining editor pass `isActiveEditor` (which treats `null` as
 * "unclaimed, all editors allowed") until the next interaction — a
 * background editor that was never focused would start handling shortcuts.
 */
export const clearActiveEditor = (editor: EditorInstance): void => {
  if (activeEditor === editor) activeEditor = null
}

/** Containers of the editors that are mounted now: added by `registerEditorRoot`, removed by `unregisterEditorRoot`. */
const mountedRoots: Set<Element> = new Set()

/** Whether the container is on screen: not under `display: none` (a host's background tab) and not detached. */
const isShown = (container: Element): boolean => container.checkVisibility?.() ?? true

/**
 * Whether the given editor should handle a document-level shortcut or clipboard event. A drawing that is not on screen
 * never does. Otherwise live focus is checked first: if `document.activeElement` sits inside some editor's container,
 * that editor is the one. The cached `activeEditor` pointer is only set on pointerdown/focusin *within* a container (see
 * EditorStartup's `activate()`), so it can go stale — e.g. a host that moves focus into a different editor by other means
 * (switching panes/leaves without a click landing inside the target container) — and is only consulted when nothing is
 * focused inside *any* editor (focus on `document.body`, the common case right after a plain click on the canvas).
 * With no active editor (none touched yet, or the active one destroyed) an editor handles the event only if no other
 * drawing is on screen with it: every mounted editor hears every document event, so "all of them" would edit drawings
 * the user is not looking at.
 */
export const isActiveEditor = (editor: EditorInstance | null): boolean => {
  const container = editor?.$container
  if (container && !isShown(container)) return false
  const focusedRoot = closestRoot(document.activeElement)
  if (focusedRoot !== document) return focusedRoot === container
  if (activeEditor !== null) return activeEditor === editor
  return [...mountedRoots].every((root) => root === container || !isShown(root))
}

/**
 * The deepest focused element, piercing shadow roots. A keydown inside a
 * shadow-DOM field (e.g. an `se-spin-input`) retargets `e.target` to the host
 * custom element, so the only reliable way to tell whether the user is typing
 * is to follow `activeElement` down through each open shadow root.
 */
export const deepActiveElement = (): Element | null => {
  let el = document.activeElement
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
  return el
}

/**
 * Whether focus is currently in a text-entry field (native input/textarea/select
 * or a contenteditable). Keystrokes there belong to the field, not to editor
 * shortcuts, so a document-level key dispatcher must stand down.
 */
export const isTypingTarget = (): boolean => {
  const el = deepActiveElement()
  if (!el) return false
  const tag = el.nodeName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable === true
}

/** A `<dialog>` shown with `showModal()`: the rest of the page is inert behind it. */
const isModalDialog = (el: Element): boolean => {
  if (el.tagName !== 'DIALOG' || !(el as HTMLDialogElement).open) return false
  try { return el.matches(':modal') } catch { return true } // a DOM without `:modal`
}

/** Whether `el`, or anything in it or in its shadow tree, is an open modal. The drawing itself holds none. */
const holdsModal = (el: Element): boolean => {
  if (el.id === 'svgcanvas') return false
  if (isModalDialog(el) || (el.getAttribute('aria-modal') === 'true' && isShown(el))) return true
  for (const child of el.shadowRoot?.children ?? []) if (holdsModal(child)) return true
  for (const child of el.children) if (holdsModal(child)) return true
  return false
}

/**
 * Whether a modal is open over the editor in `container`: one of its own dialogs or overlays, or a `<dialog>` a component
 * appended to `<body>`. It has the keyboard then, wherever focus is (a click on its title leaves focus on `<body>`), so no
 * shortcut reaches the drawing behind it. A new modal needs nothing but `showModal()` or `aria-modal="true"`.
 * (VectorCraft's shortcuts stand down the same way, on whether a dialog is open: `any_dialog_open`, crates/ui-egui.)
 */
export const modalOpen = (container: Element | null | undefined): boolean =>
  (container instanceof Element && holdsModal(container)) ||
  Array.from(document.body.children).some((el) => (el.tagName === 'DIALOG' || el.tagName.startsWith('SE-')) && holdsModal(el))

/** Whether the focus is on, or in, a control of a popover or dialog: anything inside a `<dialog>` or `role="dialog"`. */
const focusInDialog = (): boolean => {
  let el = deepActiveElement()
  while (el) {
    if (el.matches('dialog, [role="dialog"]')) return true
    // up the tree as it is composed: through a slot, and out of a shadow root
    el = el.assignedSlot ?? el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null
  }
  return false
}

/** Whether one of the editor's menus (the main menu, a right-click menu) is open: it has the keys then, wherever focus is. */
const menuOpen = (container: Element): boolean =>
  Array.from(container?.querySelectorAll?.('se-menu, se-cmenu_canvas-dialog, se-cmenu-layers') ?? [])
    .some((host) => Array.from(host.shadowRoot?.querySelectorAll('[role="menu"], .contextMenu') ?? []).some((menu) => menu.checkVisibility?.() ?? false))

/**
 * Whether a document-level key event whose native target is `target` belongs
 * to the editor whose container is `container`: the target is `<body>` (no
 * live focus, e.g. right after a plain click on a non-focusable canvas
 * child), the container itself, or a descendant of it — and the user isn't
 * currently typing in a field.
 * This used to be a bare `target.nodeName === 'BODY'` check in EditorStartup,
 * which held only as long as nothing inside svgedit ever took real DOM focus.
 * `activate()` (EditorStartup's constructor) now focuses the container on
 * every pointerdown/focusin so `isActiveEditor()`'s live-focus check has
 * something to resolve — which means `target` is the container (or a
 * descendant) on essentially every keystroke after the first click, not
 * `<body>`. A bare BODY check silently kills any handler gated on it the
 * moment focus leaves `<body>` (e.g. the Cmd/Ctrl+V paste-fallback armer —
 * see pasteFallbackArmer.js — on hosts that never dispatch a native `paste`
 * DOM event, such as Obsidian/Electron).
 *
 * Given the keyboard event, a key without Cmd or Ctrl pressed on a control of a popover (a slider's arrows, Delete on one
 * of its buttons, Space to press it) is that control's, not a shortcut on the drawing behind it; so is one pressed while a
 * menu is open. A chord is still the editor's: undo works with a popover open. (VectorCraft gives an open popup the keys:
 * `dialog_has_keys`, and a focused or open menu: `canvas_has_keys`, crates/ui-egui.)
 */
export const ownsKeyEvent = (container: Element, target: EventTarget | null, event?: Event): boolean => {
  const owned = target === document.body || target === container || !!container?.contains((target as Node))
  if (!owned || isTypingTarget() || modalOpen(container)) return false
  const key = event && 'key' in event ? event as KeyboardEvent : null
  return !key || key.metaKey || key.ctrlKey || !(focusInDialog() || menuOpen(container))
}

/**
 * Text is selected in the page outside `container` (a note beside the drawing): a Cmd/Ctrl+C or X is then the user
 * copying that text, so the hotkey and the native copy listener both leave it to the browser.
 */
export const pageTextSelectedOutside = (container: Element): boolean => {
  const sel = document.getSelection()
  return !!sel && !sel.isCollapsed && !container.contains(sel.anchorNode)
}

/**
 * Whether a document-level key or clipboard event aimed at `target` is input to `editor`: it is the active editor and the
 * event was made in it, or on the page with nothing focused. Every document listener that acts on a drawing asks this.
 * @param target where the event counts as made, when that is not its own target
 */
export const ownsInput = (editor: EditorInstance, event: Event, target: EventTarget | null = event.target): boolean =>
  isActiveEditor(editor) && ownsKeyEvent(editor.$container, target, event)

/**
 * Resolve the `.svg_editor` root of the currently active editor, for helpers
 * that operate on "the" editor when no explicit instance is given (see
 * `themeUtil.applyTheme` / `uiMode.applyUiMode`). With 2+ editors mounted, a
 * bare `document.querySelector('.svg_editor')` always resolves to the first
 * one in DOM order regardless of which the caller meant; routing through the
 * same `activeEditor` pointer the rest of this module uses keeps that default
 * consistent with which editor last had focus. Falls back to the first
 * `.svg_editor` in the document for the single-editor/no-interaction-yet case.
 */
export const getActiveRoot = (): Element | null => activeEditor?.$container?.querySelector('.svg_editor') ?? document.querySelector('.svg_editor')

/**
 * container element -> the Editor instance mounted in it. Weak, so a destroyed
 * editor's entry disappears with its container.
 */
const editorsByRoot: WeakMap<Element, EditorInstance> = new WeakMap()

/**
 * Record which editor owns `container` (called once from the editor
 * constructor, next to the `data-svgedit-root` tagging).
 */
export const registerEditorRoot = (container: Element, editor: EditorInstance): void => {
  editorsByRoot.set(container, editor)
  mountedRoots.add(container)
}

/** The editor in `container` was destroyed: it no longer counts as a drawing on screen. */
export const unregisterEditorRoot = (container: Element): void => { mountedRoots.delete(container) }

/**
 * The editor that owns `el`, found by walking up to its `data-svgedit-root`
 * container — across shadow-DOM boundaries, so a component nested in another
 * component's shadow root still resolves. This is the multi-editor-safe
 * replacement for reading the `window.svgEditor` global, which only ever
 * points at *one* editor and goes stale after the user switches panes (timers,
 * awaited dialogs, promise continuations).
 * Falls back to the active editor (or the `window.svgEditor` global) when `el`
 * is not inside a registered editor container yet — e.g. a custom element's constructor
 * running before it is attached, or a dialog appended to `document.body` — so
 * the single-editor/standalone case behaves exactly as before.
 */
export const ownerEditor = (el: Node | null): EditorInstance | null => {
  let node = el
  while (node) {
    const root = (node as Element).closest?.('[data-svgedit-root]')
    if (root) return editorsByRoot.get(root) ?? activeEditor ?? window.svgEditor ?? null
    node = (node.getRootNode?.() as ShadowRoot).host
  }
  return activeEditor ?? window.svgEditor ?? null
}

/**
 * `ownerEditor(el)` for code that only runs inside a mounted editor (a component's event handlers, after it is attached):
 * the editor, or an error that names the element instead of a `TypeError` on `null`.
 */
export const requireOwnerEditor = (el: Node | null): EditorInstance => {
  const editor = ownerEditor(el)
  if (!editor) throw new Error(`No editor owns <${el?.nodeName?.toLowerCase() ?? 'element'}>`)
  return editor
}

/** Controls Space presses. */
const PRESSABLE = 'button, [role="button"], [role="menuitem"], se-button, se-menu'
let pointerDown = false
let keyboardFocused: EventTarget | null = null
if (typeof document !== 'undefined') {
  // what took the focus outside a pointer press was reached with the keyboard (`:focus-visible` is no use: Chrome turns it
  // on at the first key after a click)
  document.addEventListener('pointerdown', () => { pointerDown = true; keyboardFocused = null }, true)
  document.addEventListener('pointerup', () => { pointerDown = false }, true)
  document.addEventListener('pointercancel', () => { pointerDown = false }, true)
  document.addEventListener('focusin', (e) => { keyboardFocused = pointerDown ? null : e.composedPath()[0] }, true)
}

/**
 * Whether a key belongs to the control that has the focus rather than to the drawing: a button the keyboard reached
 * (VectorCraft gives the canvas its keys only while no other widget has the focus, `canvas_has_keys`).
 */
export const buttonHasKeys = (target: EventTarget | null): boolean =>
  target instanceof Element && keyboardFocused !== null && !!target.closest(PRESSABLE)
