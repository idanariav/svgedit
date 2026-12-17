/**
 * What the action bar offers: the selection's kind, the default actions for each kind and the user's settings (which
 * defaults are hidden, whether the favorites join them). No DOM: `actionBar.ts` draws what `barItems` returns.
 *
 * The idea is VectorCraft's Contextual Task Bar (https://github.com/storytold/vectorcraft,
 * `crates/ui-egui/src/canvas/task_bar.rs`, MIT OR Apache-2.0): the next likely steps for what is selected, beside it.
 */

/** The kinds of selection the bar has defaults for. */
export type SelectionKind = 'multi' | 'group' | 'clipped' | 'text' | 'image' | 'path' | 'shape' | 'other'

export const SELECTION_KINDS: SelectionKind[] = ['multi', 'group', 'clipped', 'text', 'image', 'path', 'shape', 'other']

const SHAPES = new Set(['rect', 'ellipse', 'circle', 'polygon', 'polyline', 'line'])

/** The kind of a selection (its elements, nulls left out by the caller). Null for an empty one. */
export const selectionKind = (elems: Element[]): SelectionKind | null => {
  if (!elems.length) return null
  if (elems.length > 1) return 'multi'
  const el = elems[0]
  if (el.hasAttribute('clip-path') || el.hasAttribute('mask')) return 'clipped'
  const tag = el.tagName.toLowerCase()
  if (tag === 'g' || tag === 'a') return 'group'
  if (tag === 'text') return 'text'
  if (tag === 'image') return 'image'
  if (tag === 'path') return 'path'
  if (SHAPES.has(tag)) return 'shape'
  return 'other'
}

/**
 * The default actions per kind, in order: command ids. One that is not enabled for the selection (its command's gate) is
 * left out when drawn, so a list may name more than one case needs (Text on path shows only for a text and a shape).
 */
export const DEFAULT_ACTIONS: Record<SelectionKind, string[]> = {
  multi: ['tool_group_elements', 'bool_union', 'tool_shape_builder', 'tool_clip_set', 'tool_text_on_path'],
  group: ['tool_ungroup', 'tool_clone'],
  clipped: ['clipmask_edit', 'clipmask_release', 'tool_clone'],
  text: ['tool_text_outlines', 'tool_clone'],
  image: ['tool_trace_image', 'tool_image_crop', 'tool_clone'],
  path: ['path_edit_nodes', 'draw_inside', 'tool_clone'],
  shape: ['tool_topath', 'draw_inside', 'tool_clone'],
  other: ['tool_clone']
}

/** The user's choices, kept as one preference (`action_bar`). */
export interface ActionBarSettings {
  /** the bar shows at all */
  on: boolean
  /** the user's favorites (the right-click menu's actions) follow the defaults */
  favorites: boolean
  /** defaults taken off the bar, as `kind:commandId` */
  hidden: string[]
}

export const DEFAULT_SETTINGS: ActionBarSettings = { on: true, favorites: false, hidden: [] }

/** Read the stored preference; anything unreadable gives the defaults. */
export const parseSettings = (raw: unknown): ActionBarSettings => {
  if (typeof raw !== 'string' || !raw) return { ...DEFAULT_SETTINGS, hidden: [] }
  try {
    const v = JSON.parse(raw) as Partial<ActionBarSettings>
    return {
      on: typeof v.on === 'boolean' ? v.on : DEFAULT_SETTINGS.on,
      favorites: typeof v.favorites === 'boolean' ? v.favorites : DEFAULT_SETTINGS.favorites,
      hidden: Array.isArray(v.hidden) ? v.hidden.filter((h): h is string => typeof h === 'string') : []
    }
  } catch {
    return { ...DEFAULT_SETTINGS, hidden: [] }
  }
}

export const serializeSettings = (s: ActionBarSettings): string => JSON.stringify(s)

/** Whether a default action of `kind` was taken off the bar. */
export const isHidden = (s: ActionBarSettings, kind: SelectionKind, id: string): boolean => s.hidden.includes(`${kind}:${id}`)

/** The settings with one default of `kind` put on or taken off the bar. */
export const withHidden = (s: ActionBarSettings, kind: SelectionKind, id: string, hidden: boolean): ActionBarSettings => {
  const key = `${kind}:${id}`
  const rest = s.hidden.filter((h) => h !== key)
  return { ...s, hidden: hidden ? [...rest, key] : rest }
}

/** One button of the bar: a default (drawn with its label) or a favorite (its icon, the label as tooltip). */
export interface BarItem { id: string, source: 'default' | 'favorite' }

/**
 * The bar's buttons for a selection of `kind`: its defaults the user kept, then (when on) the favorites that are not
 * already there; only enabled commands, each once.
 */
export const barItems = (kind: SelectionKind, settings: ActionBarSettings, favorites: string[], enabled: (id: string) => boolean): BarItem[] => {
  const items: BarItem[] = []
  const seen = new Set<string>()
  for (const id of DEFAULT_ACTIONS[kind]) {
    if (isHidden(settings, kind, id) || seen.has(id) || !enabled(id)) continue
    seen.add(id)
    items.push({ id, source: 'default' })
  }
  if (settings.favorites) {
    for (const id of favorites) {
      if (seen.has(id) || !enabled(id)) continue
      seen.add(id)
      items.push({ id, source: 'favorite' })
    }
  }
  return items
}

/** A rectangle in screen pixels. */
export interface Box { left: number, top: number, right: number, bottom: number }

/**
 * Where the bar goes (its top-left, in screen pixels) for a selection box `sel` inside the visible canvas `view`:
 * centred under the selection, above it when there is no room below (clear of the rotate grip), and inside the view
 * whatever happens (a selection that fills the view gets the bar at the view's bottom edge). Null while the selection
 * is out of view (scrolled away): the bar then has nothing to stand beside, and it would only cover other art.
 */
export const placeBar = (sel: Box, view: Box, width: number, height: number, gap = 14, aboveGap = 36, margin = 8): { x: number, y: number } | null => {
  if (sel.right < view.left || sel.left > view.right || sel.bottom < view.top || sel.top > view.bottom) return null
  const centre = (sel.left + sel.right) / 2
  const x = Math.min(Math.max(centre - width / 2, view.left + margin), Math.max(view.left + margin, view.right - margin - width))
  let y = sel.bottom + gap
  if (y + height > view.bottom - margin) {
    const above = sel.top - aboveGap - height
    y = above >= view.top + margin ? above : view.bottom - margin - height
  }
  return { x, y: Math.max(y, view.top + margin) }
}
