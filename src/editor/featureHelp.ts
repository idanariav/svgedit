/**
 * featureHelp.ts — "show me where" and "read the docs" for the feature index (`features.ts`).
 *
 * `revealFeature` switches the Right Panel to the tab holding a feature's control (or opens the View menu holding it) and flashes it; when the control is
 * hidden because the selection does not suit it, it shows the feature's `needs` hint at the top of that tab instead
 * (the Properties tab for controls outside the panel), and the hint removes itself once the control appears.
 * `addSectionHelpButtons` puts a "?" docs button on every panel section header that holds a feature's control.
 * Docs open in a new window (a host such as Obsidian hands it to the system browser); `docsBaseUrl: ''` turns
 * every docs link off.
 * @module featureHelp
 */
import { FEATURES, docsUrl, type Feature } from './features.ts'

const FLASH_CLASS = 'cmd-search-flash'
const FLASH_DURATION_MS = 900
const HINT_CLASS = 'feature_hint'
const HELP_CLASS = 'section_help'

/** Shown: laid out, and not inside a `display: none` ancestor. */
const isShown = (el: Element): boolean => (el as HTMLElement).getClientRects().length > 0

/**
 * The shown flyout (a tool slot, "Additional tools") a hidden tool button is folded into: the way to reach it. A slot
 * can itself be in the drawer, so the nearest one that shows.
 */
const shownFlyout = (el: Element): Element | null => {
  for (let host = el.parentElement?.closest('se-flyingbutton, se-tool-overflow'); host; host = host.parentElement?.closest('se-flyingbutton, se-tool-overflow')) {
    if (isShown(host)) return host
  }
  return null
}

const flash = (el: Element): void => {
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  el.classList.add(FLASH_CLASS)
  setTimeout(() => el.classList.remove(FLASH_CLASS), FLASH_DURATION_MS)
}

/** The editor's docs page for a feature, or null when docs links are off. */
export const featureDocsUrl = (editor: EditorInstance, slug: string): string | null =>
  docsUrl(editor.configObj.curConfig.docsBaseUrl, slug)

/** Open a feature's docs page; false when docs links are off. */
export const openFeatureDocs = (editor: EditorInstance, slug: string): boolean => {
  const url = featureDocsUrl(editor, slug)
  if (!url) return false
  window.open(url, '_blank', 'noopener')
  return true
}

const removeHint = (editor: EditorInstance): void => {
  editor.$container.querySelectorAll(`.${HINT_CLASS}`).forEach((h) => {
    (h as HTMLElement & { _observer?: MutationObserver })._observer?.disconnect()
    h.remove()
  })
}

/** The hint, at the top of `tabPanel`; it goes away when `target` is shown or on ✕. */
const showHint = (editor: EditorInstance, feature: Feature, target: Element, tabPanel: Element): void => {
  const t = editor.i18next.t.bind(editor.i18next)
  const hint = document.createElement('div') as HTMLDivElement & { _observer?: MutationObserver }
  hint.className = HINT_CLASS
  hint.setAttribute('role', 'status')
  const text = document.createElement('span')
  text.innerHTML = '<strong></strong> '
  text.querySelector('strong')!.textContent = feature.label
  text.append(feature.needs ?? '')
  hint.append(text)
  const url = featureDocsUrl(editor, feature.slug)
  if (url) {
    const more = document.createElement('a')
    more.href = url
    more.target = '_blank'
    more.rel = 'noopener'
    more.textContent = t('feature_help.learn_more')
    hint.append(more)
  }
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'feature_hint_close'
  close.setAttribute('aria-label', t('feature_help.dismiss'))
  close.textContent = '✕'
  close.addEventListener('click', () => removeHint(editor))
  hint.append(close)
  tabPanel.prepend(hint)

  // The target appears when the selection changes: its panel or one of its ancestors flips `style` / `class`.
  const observer = new MutationObserver(() => { if (isShown(target)) removeHint(editor) })
  for (let el: Element | null = target; el && el !== editor.$container; el = el.parentElement) {
    observer.observe(el, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] })
  }
  hint._observer = observer
}

/**
 * Show where a feature lives: open its Right Panel tab, then flash the control (or the flyout a tool is folded
 * into), or show the `needs` hint when the selection hides the control. Returns false when the control is not in
 * this editor (an extension the host left out).
 */
export const revealFeature = (editor: EditorInstance, feature: Feature): boolean => {
  removeHint(editor)
  const target = editor.$container.querySelector(feature.target)
  if (!target) return false
  const tabPanel = target.closest('.sidepanel_tabpanel')
  editor.rightPanel.reveal(target)
  // a view toggle: open the View menu and flash its row
  if (target.closest('#editor_panel')) {
    editor.topPanel.toggleViewTray(true)
    flash(target.closest('.vm-row') ?? target)
    return true
  }
  const shown = isShown(target) ? target : shownFlyout(target)
  if (shown) {
    flash(shown)
    return true
  }
  if (!feature.needs) return true
  const hintPanel = tabPanel ?? editor.$container.querySelector('#tab_properties')
  if (!hintPanel) return true
  if (!tabPanel) {
    editor.rightPanel.toggleSidePanel(true)
    editor.rightPanel.activateTab('properties')
  }
  showHint(editor, feature, target, hintPanel)
  return true
}

/**
 * Add a "?" docs button to each panel section header that holds a feature's control (the first feature listed for
 * a section wins). Idempotent; call it once the extensions have added their sections.
 */
export const addSectionHelpButtons = (editor: EditorInstance): void => {
  if (!editor.configObj.curConfig.docsBaseUrl) return
  const t = editor.i18next.t.bind(editor.i18next)
  for (const feature of FEATURES) {
    const section = editor.$container.querySelector(feature.target)?.closest('.sidepanel_section')
    const label = section?.querySelector('.sidepanel_section_label')
    if (!section || !label || section.querySelector(`.${HELP_CLASS}`)) continue
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = HELP_CLASS
    btn.dataset.slug = feature.slug
    btn.textContent = '?'
    btn.title = t('feature_help.docs_for', { name: feature.label })
    btn.setAttribute('aria-label', btn.title)
    btn.addEventListener('click', (e) => {
      // a label can be a <summary> or a disclosure button: the click must not also toggle it
      e.preventDefault()
      e.stopPropagation()
      openFeatureDocs(editor, feature.slug)
    })
    // a button cannot sit inside a button label, so it goes beside it there
    if (label.tagName === 'BUTTON') label.after(btn)
    else label.append(btn)
  }
}
