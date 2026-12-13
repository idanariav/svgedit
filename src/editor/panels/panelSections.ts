/**
 * The Properties panel's sections: where each goes and whether it is folded. The panel is one scroll of slots in a fixed
 * order (Document, Transform, Shape, Appearance, Effects, Actions, Identity); a section, built in `RightPanel.html` or
 * added by an extension through `placeSection`, sits in its slot by its `data-order`, so the order never depends on
 * which extension loaded first. A click on a section's header folds it; the folds are kept in the `panel_folds` pref.
 * Effect sections (`.fx_section`) keep their own fold-while-unused behaviour (`extensions/fxDisclosure.ts`).
 */

export const SLOTS = ['document', 'transform', 'shape', 'appearance', 'effects', 'actions', 'identity'] as const
export type Slot = typeof SLOTS[number]

/** Section key → folded, as the user left it; a key that is absent takes the section's default (`data-folded`). */
export type Folds = Record<string, boolean>

/** The saved folds (the `panel_folds` pref, JSON); anything unreadable is no folds. */
export const parseFolds = (raw: unknown): Folds => {
  if (typeof raw !== 'string' || !raw) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === 'boolean')) as Folds
  } catch {
    return {}
  }
}

/** Whether a section is folded: as the user left it, else its default. */
export const isFolded = (folds: Folds, key: string, byDefault: boolean): boolean => folds[key] ?? byDefault

/**
 * The folds after the user folds or unfolds a section; a choice equal to the default is dropped, so a changed default
 * reaches every user who never touched that section.
 */
export const withFold = (folds: Folds, key: string, folded: boolean, byDefault: boolean): Folds => {
  const next = { ...folds }
  if (folded === byDefault) delete next[key]
  else next[key] = folded
  return next
}

/** Element names the panel header names (`properties.kinds.<key>`); any other is an "Object". */
const NAMED_KINDS = new Set(['rect', 'ellipse', 'circle', 'line', 'path', 'polygon', 'polyline', 'text', 'image', 'g', 'a', 'use', 'foreignObject'])

/**
 * The locale key (under `properties.kinds.`) of what the panel header calls the selection: `none` with nothing selected,
 * `multi` for several objects, `frame` for a frame, else the element's kind.
 */
export const kindKey = (elem: Element | null, count: number): string => {
  if (count > 1) return 'multi'
  if (!elem) return 'none'
  if (elem.tagName === 'rect' && elem.hasAttribute('data-frame')) return 'frame'
  return NAMED_KINDS.has(elem.tagName) ? elem.tagName : 'other'
}

/** The slot container of the panel (`.props_slot[data-slot]`). */
const slotOf = (panel: ParentNode, slot: Slot): Element | null => panel.querySelector(`.props_slot[data-slot="${slot}"]`)

/**
 * Put a section (or each element of a fragment) in its slot, after the sections of a lower or equal order. A section
 * that is not an effect section and has an id becomes foldable under that id.
 * @param panel the Properties tab (`#tab_properties`); when it is missing the nodes are left where they are
 * @param nodes the section, or a fragment of sections
 * @param slot where it belongs
 * @param order its place in the slot (10, 20, …; the built-in sections use multiples of 10)
 * @returns whether the panel took it
 */
export const placeSection = (panel: ParentNode | null, nodes: Node, slot: Slot, order = 50): boolean => {
  const host = panel && slotOf(panel, slot)
  if (!host) return false
  const sections = nodes instanceof DocumentFragment ? [...nodes.children] : [nodes as Element]
  for (const section of sections) {
    ;(section as HTMLElement).dataset.order = String(order)
    if (section.id && !section.classList.contains('fx_section') && !(section as HTMLElement).dataset.fold) {
      ;(section as HTMLElement).dataset.fold = section.id
    }
    const next = [...host.children].find((s) => Number((s as HTMLElement).dataset.order ?? 50) > order)
    host.insertBefore(section, next ?? null)
  }
  return true
}

/** A section's own header: the label that folds it. */
const headerOf = (section: Element): HTMLElement | null =>
  [...section.children].find((c) => c.classList.contains('sidepanel_section_label')) as HTMLElement | undefined ?? null

/** The sections of the panel that fold (`[data-fold]`). */
const foldable = (panel: Element): HTMLElement[] => [...panel.querySelectorAll<HTMLElement>('.sidepanel_section[data-fold]')]

export interface SectionFolds {
  /** Apply the saved folds to every foldable section (call again once extensions have added theirs). */
  sync: () => void
  /** Unfold the section holding `el` (a search result or a feature to show), without saving it. */
  reveal: (el: Element) => void
}

/**
 * Make the panel's section headers fold their sections.
 * @param panel the Properties tab
 * @param load reads the saved folds (the pref)
 * @param save stores them
 */
export const wireSectionFolds = (panel: HTMLElement, load: () => unknown, save: (raw: string) => void): SectionFolds => {
  const setFolded = (section: HTMLElement, folded: boolean): void => {
    section.classList.toggle('folded', folded)
    const header = headerOf(section)
    if (!header) return
    header.setAttribute('role', 'button')
    header.tabIndex = 0
    header.ariaExpanded = String(!folded)
  }
  const sync = (): void => {
    const folds = parseFolds(load())
    for (const section of foldable(panel)) {
      setFolded(section, isFolded(folds, String(section.dataset.fold), section.hasAttribute('data-folded')))
    }
  }
  const toggle = (header: Element): void => {
    const section = header.parentElement as HTMLElement | null
    if (!section?.dataset.fold || headerOf(section) !== header) return
    const folded = !section.classList.contains('folded')
    setFolded(section, folded)
    save(JSON.stringify(withFold(parseFolds(load()), section.dataset.fold, folded, section.hasAttribute('data-folded'))))
  }
  panel.addEventListener('click', (e) => {
    const target = e.target as Element
    // a button in the header (the "?" docs link) does its own thing
    if (target.closest('button, se-button, a')) return
    const header = target.closest('.sidepanel_section_label')
    if (header) toggle(header)
  })
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const header = (e.target as Element).closest?.('.sidepanel_section_label')
    if (!header || header !== e.target) return
    e.preventDefault()
    toggle(header)
  })
  const reveal = (el: Element): void => {
    const section = el.closest<HTMLElement>('.sidepanel_section[data-fold]')
    if (section && panel.contains(section)) setFolded(section, false)
  }
  sync()
  return { sync, reveal }
}
