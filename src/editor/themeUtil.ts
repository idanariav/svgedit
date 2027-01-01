// themeUtil.ts — `applyTheme(theme, rootEl)` — canonical theme helper
import { getActiveRoot } from './domScope.ts'

/**
 * Apply a named theme to the editor root element.
 * Toggles `theme-light` / `theme-dark` classes on `.svg_editor`.
 * Hosts (e.g. obsidian-svgedit-plugin) can also toggle these classes directly
 * without going through the preference dialog.
 * @param theme - 'light' | 'dark'
 * @param rootEl - optional override; defaults to the active editor
(or the first `.svg_editor` in the document if none is active yet)
 */
export const applyTheme = (theme: string, rootEl?: Element) => {
  const el = rootEl ?? getActiveRoot()
  if (!el) return
  const isDark = theme === 'dark'
  el.classList.toggle('theme-dark', isDark)
  el.classList.toggle('theme-light', !isDark)
}

/**
 * The theme `rootEl` shows now. Read this, not the stored `theme` preference: a host may set the class itself, and the
 * preference is only what the next session starts with.
 */
export const themeOf = (rootEl: Element): 'light' | 'dark' =>
  rootEl.classList.contains('theme-dark') ? 'dark' : 'light'

/**
 * The `.svg_editor` that owns `el`: found by walking up to its
 * `[data-svgedit-root]` container (across shadow-DOM boundaries), falling back
 * to the active editor's root for an element that isn't mounted in one (e.g. a
 * standalone alert appended to `document.body`).
 */
export const editorRootFor = (el: Node | null): Element | null => {
  let node = el
  while (node) {
    const container = (node as Element).closest?.('[data-svgedit-root]')
    if (container) return container.querySelector('.svg_editor')
    node = (node.getRootNode?.() as ShadowRoot).host
  }
  return getActiveRoot()
}

/** Design tokens (see CLAUDE.md "Theming conventions") a dialog inherits from its editor. */
export const DIALOG_TOKENS = [
  '--ui-font', '--fg', '--muted', '--icon', '--icon-hover', '--icon-hover-bg', '--icon-active-bg',
  '--accent', '--accent-soft', '--accent-border', '--chrome-bg', '--chrome-border',
  '--field-bg', '--field-border', '--group-bg', '--group-border', '--canvas-bg'
]

/**
 * Mirror the owning editor's light/dark theme onto a dialog or menu host as
 * `theme-dark` / `theme-light`, with the resolved design tokens. Whatever is
 * mounted outside `.svg_editor` inherits none of them: a custom element is also
 * listed in the token blocks of `svgedit.css` (see
 * `tests/unit/dialog-theme-tokens.test.js`), where this class picks the dark set.
 * Call it each time the surface opens, since the theme can change between opens.
 * @param host - the dialog or menu element
 */
export const syncDialogTheme = (host: Element): void => {
  const root = editorRootFor(host)
  const isDark = !!root && themeOf(root) === 'dark'
  host.classList.toggle('theme-dark', isDark)
  host.classList.toggle('theme-light', !isDark)
  // A host that overrides tokens on `.svg_editor` (inline or via a stylesheet rule)
  // can't reach a dialog that sits outside it, so carry the resolved values across.
  if (root) {
    const computed = getComputedStyle(root)
    for (const token of DIALOG_TOKENS) {
      const value = computed.getPropertyValue(token).trim()
      if (value) (host as HTMLElement).style.setProperty(token, value)
    }
  }
}
