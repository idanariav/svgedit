/**
 * hostTitle.ts — what an `se-*` element does with its own `title` attribute, which templates write as a locale key.
 *
 * That attribute is also the browser's tooltip for whatever of the component has none of its own (a spin field's label,
 * the rounded corner of a button), and the bubble's (`tooltips.ts`), so a key in it is replaced by its words.
 * @module hostTitle
 */
import i18next from 'i18next'

/**
 * @param el the component
 * @param value its `title`, as just written
 * @returns whether there is nothing to redraw: the title is held back while hovered (empty or absent), or it was a key
 * and has been replaced by its text, which brings the component here again.
 */
export const takeHostTitle = (el: Element, value: string | null): boolean => {
  if (!value) return true
  if (!i18next.exists(value)) return false
  const text = i18next.t(value)
  if (text === value) return false
  el.setAttribute('title', text)
  return true
}
