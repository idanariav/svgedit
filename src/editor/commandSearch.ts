/**
 * commandSearch.ts — data + activation logic for the Command Search popup.
 *
 * Reuses the existing favoritable-action catalog (`favoriteActions.js`,
 * itself a superset of the hotkey registry) rather than building a second
 * one. The only new piece here is *activation*: a plain trigger action
 * (button/menu item) is run in place, but a "value control" (stroke width,
 * fill/stroke colour) is *revealed* instead — switching the Right Panel to
 * whichever tab hosts it (auto-detected via the closest `.sidepanel_tabpanel`
 * ancestor, so no per-setting tab map needs to be maintained), then either
 * opening its picker dialog (fill/stroke colour) or scrolling/focusing/
 * flashing the field in place (stroke width). A *feature* result (`features.ts`, id `feature:<slug>`) shows where
 * the feature lives (`revealFeature`) and carries a link to its docs page.
 *
 * @module commandSearch
 */
import { buildFavoritesCatalog, isValueControl, runFavoriteTrigger } from './favoriteActions.ts'
import { FEATURES, featureBySlug } from './features.ts'
import { revealFeature } from './featureHelp.ts'

/** Value controls whose "reveal" is opening a colour picker dialog directly. */
const COLOR_VALUE_CONTROLS = new Set(['fill_color', 'stroke_color'])

/** Id prefix of a feature result. */
export const FEATURE_PREFIX = 'feature:'

export interface CommandSearchItem { id: string, label: string, keywords?: string[] }
export interface CommandSearchGroup { group: string, actions: CommandSearchItem[] }

const FLASH_CLASS = 'cmd-search-flash'
const FLASH_DURATION_MS = 900

/**
 * Grouped, display-ready catalog of every searchable command, for the
 * Command Search popup: the favorites catalog, then the features whose
 * control this editor has (a host may leave an extension out).
 */
export const buildCommandSearchCatalog = (editor: EditorInstance): CommandSearchGroup[] => {
  const features = FEATURES
    .filter((f) => editor.$container.querySelector(f.target))
    .map((f) => ({ id: FEATURE_PREFIX + f.slug, label: f.label, keywords: f.keywords }))
  const catalog: CommandSearchGroup[] = buildFavoritesCatalog(editor)
  return features.length ? [...catalog, { group: editor.i18next.t('command_search.features'), actions: features }] : catalog
}

/**
 * Match rank of a label for a query: 0 = label starts with it, 1 = a word in
 * the label starts with it, 2 = substring anywhere, null = no match.
 * @param q lower-cased, trimmed query
 */
const rankLabel = (label: string, q: string): number | null => {
  const l = label.toLowerCase()
  if (l.startsWith(q)) return 0
  if (l.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 1
  return l.includes(q) ? 2 : null
}

/** Rank of an item: its label's, else a keyword's (never better than a word-start match). */
const rankItem = (item: CommandSearchItem, q: string): number | null => {
  const byLabel = rankLabel(item.label, q)
  if (byLabel !== null || !item.keywords) return byLabel
  const byKeyword = item.keywords.map((k) => rankLabel(k, q)).filter((r): r is number => r !== null)
  return byKeyword.length ? Math.max(1, Math.min(...byKeyword)) : null
}

/**
 * Filter + rank a catalog for a query. Within a group, exact-prefix matches
 * come first, then word-start, then substring (a keyword match counts as
 * word-start at best); groups are ordered by their best match. An empty
 * query returns the catalog unchanged.
 */
export const filterCommandCatalog = (catalog: CommandSearchGroup[], query: string): CommandSearchGroup[] => {
  const q = query.trim().toLowerCase()
  if (!q) return catalog
  return catalog
    .map((g, order) => {
      const ranked = g.actions
        .map((a, i) => ({ a, r: rankItem(a, q), i }))
        .flatMap((x) => (x.r === null ? [] : [{ ...x, r: x.r }]))
        .sort((x, y) => x.r - y.r || x.i - y.i)
      return { group: g.group, actions: ranked.map((x) => x.a), best: ranked[0]?.r ?? 3, order }
    })
    .filter((g) => g.actions.length)
    .sort((x, y) => x.best - y.best || x.order - y.order)
    .map(({ group, actions }) => ({ group, actions }))
}

/** Scroll a field into view, briefly flash-highlight it, and focus it. */
const revealField = (el: Element | null): void => {
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  el.classList.add(FLASH_CLASS)
  setTimeout(() => el.classList.remove(FLASH_CLASS), FLASH_DURATION_MS)
  ;(el as HTMLElement).focus?.()
}

/**
 * Activate a Command Search result: reveal the Right Panel tab that hosts
 * the target element (if any), then either run the action (trigger) or
 * reveal the setting (value control).
 */
export const activateCommandSearchResult = (editor: EditorInstance, id: string): void => {
  if (id.startsWith(FEATURE_PREFIX)) {
    const feature = featureBySlug(id.slice(FEATURE_PREFIX.length))
    if (feature) revealFeature(editor, feature)
    return
  }
  // Scoped to the editor's own container (editor.$id), not a global
  // getElementById: svgedit's chrome ids repeat across every open editor
  // instance, so a global lookup could resolve to another pane's element.
  const el = editor.$id(id) ?? editor.hotkeys.getAction(id)?.el
  const tabPanel = el?.closest?.('.sidepanel_tabpanel')
  if (tabPanel) {
    editor.rightPanel.toggleSidePanel(true)
    editor.rightPanel.activateTab(tabPanel.id.replace('tab_', ''))
  }

  if (isValueControl(id)) {
    if (COLOR_VALUE_CONTROLS.has(id)) {
      (editor.$id(id) as { openColorDialog?: () => void } | null)?.openColorDialog?.()
    } else {
      revealField(editor.$id(id))
    }
    return
  }

  runFavoriteTrigger(editor, id)
}
