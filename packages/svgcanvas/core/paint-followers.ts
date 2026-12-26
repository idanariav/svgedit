/**
 * Which generated copies paint what a shape paints: the outline a Draw Inside group keeps over its art
 * (core/draw-inside.ts) and the layer that draws a shape's aligned or blended stroke (core/paint-layers.ts).
 *
 * Both take the shape's stroke again on every commit and lie over it. So they are not a second user of its gradient,
 * and whatever changes the shape's paint before a commit (a preview, a drag, a gradient copied for the shape) has to
 * reach them too. Every such place asks here.
 *
 * (VectorCraft keeps a gradient as a value on the paint and draws such outlines from the shape at render time, so it has
 * neither question; SVG shares `<defs>`, so the answer lives in one place instead.)
 * @module paint-followers
 * @license MIT
 */

/** Whether the element with these attributes is such a copy. */
export const followsPaint = (attr: (name: string) => string | null | undefined): boolean =>
  attr('se:draw-inside-stroke') != null || attr('se:layer') === 'base-stroke'

/**
 * The copies that follow the paint of any of `els`: beside each, in the wrapper that holds them. Each parent is read once
 * however many of its children are asked for (a layer of thousands of shapes scanned per shape is quadratic).
 */
export const paintFollowersOf = (els: readonly Element[]): Element[] => {
  const parents = new Set<Element>()
  for (const el of els) {
    if (el.tagName === 'g' || el.hasAttribute('se:layer') || el.hasAttribute('se:draw-inside-stroke')) continue
    if (el.parentElement) parents.add(el.parentElement)
  }
  return Array.from(parents).flatMap((p) => Array.from(p.children).filter((c) => followsPaint((name) => c.getAttribute(name))))
}

/** The copies that follow `el`'s paint. */
export const paintFollowers = (el: Element): Element[] => paintFollowersOf([el])
