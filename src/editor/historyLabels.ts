/**
 * historyLabels.ts — how the editor names an undo step: the canvas labels its steps in English (`transact('Corner radius', …)`), and
 * the editor shows them in the interface language, so a label is looked up here by its slug (`history.steps.<slug>` in the locale).
 * A step named from a shape or an attribute ("Change rect x") keeps its verb, translated, and the rest as it was written; any other
 * name is shown as written (a command's step is already named in the interface language, `CommandRegistry.labelFor`).
 *
 * VectorCraft's History panel does the same with a template and a name (`crates/ui-egui/src/panels/history.rs`, `entry_name`).
 * @module historyLabels
 * @license MIT
 */

/** The key a step label has in `history.steps`: lower case, every run of other characters one underscore. */
export const stepSlug = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')

/** The verbs that name a step after what it was done to, and the `history.templates` key of each. */
const TEMPLATED = /^(Change|Create|Delete|Move) (\S.*)$/

/** What the editor needs of the translator (`i18next.t`, or a stand-in). */
export type Translate = (key: string, options?: Record<string, unknown>) => string

/** The name of an undo step in the interface language. */
export const stepName = (label: string, t: Translate): string => {
  const slug = stepSlug(label)
  if (!slug) return label
  const key = `history.steps.${slug}`
  const own = t(key)
  if (own && own !== key) return own
  const m = TEMPLATED.exec(label)
  if (m) {
    const tkey = `history.templates.${m[1].toLowerCase()}`
    const out = t(tkey, { what: m[2] })
    if (out && out !== tkey) return out
  }
  return label
}
