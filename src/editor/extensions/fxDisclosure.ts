/**
 * @file fxDisclosure.ts
 *
 * @license Apache-2.0
 *
 * Collapsible sections (Shadow, the Glow groups, Brush): a section the selection does not use (`data-off`) shows only its
 * header; a click on the header's disclosure button opens it (`data-open`) to set the effect up, and a section in use is
 * always open. Opening is a view state: it resets when the selection changes. The CSS is in `svgedit.css` (`.fx_section`).
 */

/** Wire the disclosure buttons (`.fx_disclosure`) of the sections (`.fx_section`) in `root`. */
export const wireDisclosures = (root: Element): void => {
  root.addEventListener('click', (e) => {
    const button = (e.target as Element).closest('.fx_disclosure')
    const section = button?.closest('.fx_section')
    if (!button || !section || !section.hasAttribute('data-off')) return
    section.toggleAttribute('data-open')
    syncDisclosure(section)
  })
}

/** Close the opened sections in `root`, itself included (a new selection), and bring the buttons' expanded state up to date. */
export const resetDisclosures = (root: Element): void => {
  const sections = [...(root.matches('.fx_section') ? [root] : []), ...Array.from(root.querySelectorAll('.fx_section'))]
  for (const section of sections) {
    section.toggleAttribute('data-open', false)
    syncDisclosure(section)
  }
}

/** The section's button says whether its fields show: in use, or opened. */
export const syncDisclosure = (section: Element): void => {
  const button = section.querySelector('.fx_disclosure') as HTMLElement | null
  if (button) button.ariaExpanded = String(!section.hasAttribute('data-off') || section.hasAttribute('data-open'))
}

/**
 * Whether a number is being typed in `panel`: refilling it from the drawing then would rewrite the text under the caret
 * ("2." reads back as "2", and the next digit makes 25).
 */
export const isTypingIn = (panel: Element): boolean => {
  const focused = panel.ownerDocument.activeElement
  return !!focused && focused.tagName === 'SE-SPIN-INPUT' && panel.contains(focused)
}
